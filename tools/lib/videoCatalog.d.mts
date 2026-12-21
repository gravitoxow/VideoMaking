export interface Pricing {
  price: Record<string, number>
  silent: Record<string, number>
  reference: Record<string, number>
  input: Record<string, number>
  imageFee: number
  minimum: number
  approx: boolean
  raw: Record<string, string> | null
}
export function parsePricing(skus: Record<string, unknown> | null | undefined, resolutions?: string[]): Pricing
export function outputFlags(raw: unknown): { audio: boolean; audioAlways: boolean; seed: boolean }
export function cleanDurations(list: number[] | null | undefined): number[] | undefined
