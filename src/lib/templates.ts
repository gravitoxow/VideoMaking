import { FastForward, Film, Image as ImageIcon, Layers, Type, type LucideIcon } from 'lucide-react'
import { nanoid } from 'nanoid'
import { defaultGenData, edgeStyle } from './store'
import type { AppEdge, AppNode, DataKind } from './types'

export interface Template {
  id: string
  title: string
  description: string
  emoji: string
  build: (origin: { x: number; y: number }) => { nodes: AppNode[]; edges: AppEdge[] }
}

function edge(source: string, target: string, targetHandle: string, kind: DataKind): AppEdge {
  return { id: `e-${nanoid(6)}`, source, sourceHandle: 'out', target, targetHandle, style: edgeStyle(kind), data: { kind } }
}

const n = (type: AppNode['type'], x: number, y: number, data: Record<string, unknown>): AppNode =>
  ({ id: `${type}-${nanoid(6)}`, type, position: { x, y }, data }) as AppNode

export const TEMPLATE_ICON: Record<string, LucideIcon> = { t2v: Type, i2v: ImageIcon, flf: Film, r2v: Layers, extend: FastForward }

export const TEMPLATES: Template[] = [
  {
    id: 't2v',
    title: 'Texto → Vídeo',
    description: 'Um prompt, um vídeo. O jeito mais rápido de começar.',
    emoji: '✍️',
    build: ({ x, y }) => {
      const p = n('prompt', x, y + 60, { text: 'Plano cinematográfico em câmera lenta de uma onda quebrando ao pôr do sol, luz dourada, gotas em suspensão, lente 35mm.' })
      const g = n('generate', x + 380, y, defaultGenData())
      return { nodes: [p, g], edges: [edge(p.id, g.id, 'prompt', 'text')] }
    },
  },
  {
    id: 'i2v',
    title: 'Imagem → Vídeo',
    description: 'Anime uma foto usando-a como primeiro quadro.',
    emoji: '🖼️',
    build: ({ x, y }) => {
      const i = n('image', x, y, { mode: 'file', label: 'Primeiro quadro' })
      const p = n('prompt', x, y + 340, { text: 'A câmera faz um push-in lento enquanto o vento move o cabelo e a roupa.' })
      const g = n('generate', x + 380, y + 40, defaultGenData())
      return { nodes: [i, p, g], edges: [edge(i.id, g.id, 'first_frame', 'image'), edge(p.id, g.id, 'prompt', 'text')] }
    },
  },
  {
    id: 'flf',
    title: 'Primeiro + último quadro',
    description: 'Defina onde o vídeo começa e termina; a IA cria a transição.',
    emoji: '🎞️',
    build: ({ x, y }) => {
      const a = n('image', x, y, { mode: 'file', label: 'Início' })
      const b = n('image', x, y + 340, { mode: 'file', label: 'Fim' })
      const p = n('prompt', x, y + 680, { text: 'Transição suave e contínua, câmera orbitando.' })
      const g = n('generate', x + 380, y + 160, defaultGenData())
      return {
        nodes: [a, b, p, g],
        edges: [edge(a.id, g.id, 'first_frame', 'image'), edge(b.id, g.id, 'last_frame', 'image'), edge(p.id, g.id, 'prompt', 'text')],
      }
    },
  },
  {
    id: 'r2v',
    title: 'Referências (personagem + voz)',
    description: 'Imagens de personagem, um vídeo de movimento e um áudio guiando a cena.',
    emoji: '🧬',
    build: ({ x, y }) => {
      const i1 = n('image', x, y, { mode: 'file', label: 'Personagem' })
      const i2 = n('image', x, y + 340, { mode: 'file', label: 'Cenário' })
      const v = n('video', x - 300, y + 170, { mode: 'file', label: 'Movimento' })
      const au = n('audio', x, y + 680, { mode: 'file', label: 'Voz / música' })
      const p = n('prompt', x, y + 860, {
        text: 'A personagem da Imagem 1 caminha pelo cenário da Imagem 2, repetindo o movimento do Vídeo 1, falando em sincronia com o Áudio 1.',
      })
      const g = n('generate', x + 400, y + 260, defaultGenData())
      return {
        nodes: [i1, i2, v, au, p, g],
        edges: [
          edge(i1.id, g.id, 'refs', 'image'),
          edge(i2.id, g.id, 'refs', 'image'),
          edge(v.id, g.id, 'refs', 'video'),
          edge(au.id, g.id, 'refs', 'audio'),
          edge(p.id, g.id, 'prompt', 'text'),
        ],
      }
    },
  },
  {
    id: 'extend',
    title: 'Gerar e estender',
    description: 'Gera um clipe e depois continua a cena a partir dele.',
    emoji: '⏩',
    build: ({ x, y }) => {
      const p1 = n('prompt', x, y + 60, { text: 'Um astronauta caminha devagar em uma praia de areia preta, neblina, entardecer.' })
      const g1 = n('generate', x + 360, y, defaultGenData())
      const p2 = n('prompt', x, y + 420, { text: 'Ele para, olha para o céu e uma nave gigante aparece entre as nuvens.' })
      const g2d = defaultGenData()
      g2d.params.task = 'extend'
      const g2 = n('generate', x + 820, y + 120, g2d)
      return {
        nodes: [p1, g1, p2, g2],
        edges: [edge(p1.id, g1.id, 'prompt', 'text'), edge(g1.id, g2.id, 'source', 'video'), edge(p2.id, g2.id, 'prompt', 'text')],
      }
    },
  },
]
