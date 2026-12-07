const frame = (body: string) =>
  `<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" width="256" height="256" viewBox="0 0 256 256">${body}</svg>`

const gradient = (id: string, from: string, to: string) =>
  `<defs><linearGradient id="${id}" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="${from}"/><stop offset="1" stop-color="${to}"/></linearGradient></defs><rect width="256" height="256" fill="url(#${id})"/>`

const outer = (logo: string) =>
  frame(
    `<rect width="256" height="256" fill="#26272b"/><image x="44" y="44" width="168" height="168" href="${logo}" xlink:href="${logo}"/>`,
  )

const dev = frame(
  `${gradient("sky", "#a5e3ff", "#2f9ee8")}<g fill="none" stroke="#0c1d2c" stroke-width="18" stroke-linecap="round" stroke-linejoin="round"><polyline points="94,86 52,128 94,170"/><polyline points="162,86 204,128 162,170"/><line x1="141" y1="70" x2="115" y2="186"/></g>`,
)

const design = frame(
  `${gradient("indigo", "#9aa5ff", "#4c43d9")}<g fill="#ffffff"><rect x="66" y="66" width="54" height="54" rx="14"/><circle cx="163" cy="93" r="27"/><rect x="66" y="136" width="54" height="54" rx="27" opacity="0.7"/><path d="M163 136 L190 163 L163 190 L136 163 Z"/></g>`,
)

const marketing = frame(
  `${gradient("coral", "#ffab94", "#f0563f")}<g fill="#ffffff"><path d="M62 108 H98 L166 72 V184 L98 148 H62 Z" stroke="#ffffff" stroke-width="10" stroke-linejoin="round"/><path d="M98 152 L112 196 H134 L122 152 Z"/></g><g fill="none" stroke="#ffffff" stroke-width="12" stroke-linecap="round"><path d="M186 104 Q202 128 186 152"/><path d="M204 88 Q230 128 204 168" opacity="0.7"/></g>`,
)

const personal = frame(
  `${gradient("amber", "#ffd66b", "#f29a0c")}<path d="M128 60 L204 124 H184 V196 H146 V154 H110 V196 H72 V124 H52 Z" fill="#3a2404" stroke="#3a2404" stroke-width="8" stroke-linejoin="round"/>`,
)

export const avatarSvg = (name: string, logo: string) => {
  if (name === "outer") return outer(logo)
  if (name === "dev") return dev
  if (name === "design") return design
  if (name === "marketing") return marketing
  return personal
}
