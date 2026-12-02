// Service registry. Each module: { id, name, section, group?, nav: [{text, href}],
// routes: [{ match: RegExp, render(match, path), nav, type, title }], home?: { name, color, href },
// tasks?: [{ title, sub, href, check: async () => boolean }] }
const SERVICES = []
export default SERVICES
