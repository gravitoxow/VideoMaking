// Organizar o Canvas: colunas da esquerda para a direita, cada nó logo antes de quem ele alimenta.
export interface Box {
  id: string
  x: number
  y: number
  width: number
  height: number
}

const GAP_X = 110
const GAP_Y = 34

/** Posição nova de cada nó. Fluxos separados ficam um embaixo do outro, e a ordem de cima para baixo é mantida. */
export function arrange(boxes: Box[], edges: { source: string; target: string }[]): Map<string, { x: number; y: number }> {
  const out = new Map<string, { x: number; y: number }>()
  if (!boxes.length) return out
  const byId = new Map(boxes.map((b) => [b.id, b]))
  const links = edges.filter((e) => byId.has(e.source) && byId.has(e.target))

  // grupos ligados entre si
  const group = new Map<string, string>()
  const root = (id: string): string => {
    const p = group.get(id) ?? id
    return p === id ? id : root(p)
  }
  for (const e of links) group.set(root(e.source), root(e.target))
  const groups = new Map<string, Box[]>()
  for (const b of [...boxes].sort((a, b) => a.y - b.y || a.x - b.x)) groups.set(root(b.id), [...(groups.get(root(b.id)) ?? []), b])

  const left = Math.min(...boxes.map((b) => b.x))
  let top = Math.min(...boxes.map((b) => b.y))
  for (const members of groups.values()) {
    // distância até o fim do fluxo (o que não alimenta ninguém fica na última coluna)
    const depth = new Map<string, number>()
    const toEnd = (id: string): number => {
      const known = depth.get(id)
      if (known != null) return known
      depth.set(id, 0) // corta um ciclo, que o Canvas não deixa criar
      const d = Math.max(0, ...links.filter((e) => e.source === id).map((e) => toEnd(e.target) + 1))
      depth.set(id, d)
      return d
    }
    const last = Math.max(...members.map((b) => toEnd(b.id)))
    const columns = Array.from({ length: last + 1 }, (_, i) => members.filter((b) => last - toEnd(b.id) === i))
    const heights = columns.map((c) => c.reduce((a, b) => a + b.height, 0) + GAP_Y * Math.max(0, c.length - 1))
    const tallest = Math.max(...heights)
    let x = left
    columns.forEach((column, i) => {
      const width = Math.max(...column.map((b) => b.width))
      let y = top + (tallest - heights[i]) / 2
      for (const b of column) {
        out.set(b.id, { x: Math.round(x + width - b.width), y: Math.round(y) })
        y += b.height + GAP_Y
      }
      x += width + GAP_X
    })
    top += tallest + GAP_Y * 2.5
  }
  return out
}
