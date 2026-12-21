export interface Cliche {
  code: string
  found: string[]
  why: string
  fix: string
}
export function findCliches(text: string): Cliche[]
export function cameraMove(text: string): string
export function hasSpeed(text: string): boolean
