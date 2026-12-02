// Service registry. Each module: { id, section, group?, nav: [{text, href}],
// routes: [{ match: RegExp, render(match, path), nav, type, title }], home?: { key, name, color, href },
// tasks?: [{ title, sub, href, check: async () => boolean }] }
import vpc from './vpc.jsx'
import ec2 from './ec2.jsx'

const SERVICES = [ec2, vpc]
export default SERVICES
