// Service registry. Each module: { id, section, group?, nav: [{text, href}],
// routes: [{ match: RegExp, render(match, path), nav, type, title }], home?: { key, name, color, href },
// tasks?: [{ title, sub, href, check: async () => boolean }] }
import vpc from './vpc.jsx'
import ec2 from './ec2.jsx'
import elb from './elb.jsx'
import asg from './asg.jsx'
import rds from './rds.jsx'
import dynamodb from './dynamodb.jsx'
import s3 from './s3.jsx'

const SERVICES = [ec2, elb, asg, s3, rds, dynamodb, vpc]
export default SERVICES
