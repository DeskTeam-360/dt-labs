/**
 * Text pasted from a dark-mode app keeps its near-white colour. The ticket view hides it (color: inherit), but an email
 * is sent as is and the customer gets unreadable light gray. Removes such colours, except inside a dark background.
 */

const NAMED: Record<string, [number, number, number]> = { white: [255, 255, 255], whitesmoke: [245, 245, 245], gainsboro: [220, 220, 220], lightgray: [211, 211, 211], lightgrey: [211, 211, 211], silver: [192, 192, 192], black: [0, 0, 0] }

function parseColor(value: string): [number, number, number] | null {
  const v = value.replace(/!important/i, '').trim().toLowerCase()
  if (NAMED[v]) return NAMED[v]
  const hex = /^#([0-9a-f]{3}|[0-9a-f]{6})(?:[0-9a-f]{2})?$/.exec(v)
  if (hex) {
    const h = hex[1].length === 3 ? hex[1].replace(/./g, '$&$&') : hex[1]
    return [parseInt(h.slice(0, 2), 16), parseInt(h.slice(2, 4), 16), parseInt(h.slice(4, 6), 16)]
  }
  const rgb = /^rgba?\(\s*(\d+)[\s,]+(\d+)[\s,]+(\d+)(?:[\s,/]+([\d.]+%?))?\s*\)$/.exec(v)
  if (!rgb || (rgb[4] !== undefined && parseFloat(rgb[4]) === 0)) return null
  return [Number(rgb[1]), Number(rgb[2]), Number(rgb[3])]
}

const isLightGray = (c: [number, number, number]) => Math.min(...c) >= 170 && Math.max(...c) - Math.min(...c) <= 40
const isDark = (c: [number, number, number]) => 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2] < 140

const VOID_TAGS = new Set(['br', 'img', 'hr', 'input', 'meta', 'link', 'col', 'area', 'wbr', 'source'])

export function stripLightTextColors(html: string): string {
  const stack: { tag: string; dark: boolean }[] = []
  return html.replace(/<(\/?)([a-zA-Z][\w:-]*)((?:[^<>"']|"[^"]*"|'[^']*')*)>/g, (full, close: string, name: string, attrs: string) => {
    const tag = name.toLowerCase()
    if (close) {
      const i = stack.map((s) => s.tag).lastIndexOf(tag)
      if (i >= 0) stack.length = i
      return full
    }
    let dark = stack.length > 0 && stack[stack.length - 1].dark
    const next = attrs.replace(/(\sstyle\s*=\s*)("([^"]*)"|'([^']*)')/i, (whole, lead: string, _q: string, dq?: string, sq?: string) => {
      const decls = (dq ?? sq ?? '').split(';')
      for (const d of decls) {
        const bg = /^\s*background(?:-color)?\s*:\s*(.+)$/i.exec(d)
        const c = bg ? parseColor(bg[1]) : null
        if (c) dark = isDark(c)
      }
      if (dark) return whole
      const kept = decls.filter((d) => {
        const m = /^\s*color\s*:\s*(.+)$/i.exec(d)
        const c = m ? parseColor(m[1]) : null
        return !c || !isLightGray(c)
      })
      if (kept.length === decls.length) return whole
      const quote = dq !== undefined ? '"' : "'"
      return `${lead}${quote}${kept.join(';')}${quote}`
    })
    if (!VOID_TAGS.has(tag) && !/\/\s*$/.test(attrs)) stack.push({ tag, dark })
    return `<${name}${next}>`
  })
}
