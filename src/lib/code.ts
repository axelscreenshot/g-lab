const ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'

export function generateRoomCode(existing: string[]): string {
  const used = new Set(existing.map((code) => code.toUpperCase()))
  for (let attempt = 0; attempt < 60; attempt += 1) {
    let code = 'GLAB-'
    for (let i = 0; i < 4; i += 1) {
      code += ALPHABET[Math.floor(Math.random() * ALPHABET.length)]
    }
    if (!used.has(code)) return code
  }
  return `GLAB-${Date.now().toString(36).slice(-4).toUpperCase()}`
}
