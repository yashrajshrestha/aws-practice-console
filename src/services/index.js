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
import lambda from './lambda.jsx'
import messaging from './messaging.jsx'
import cloudwatch from './cloudwatch.jsx'
import edge from './edge.jsx'
import secrets from './secrets.jsx'
import iamusers from './iamusers.jsx'
import integration from './integration.jsx'
import platform from './platform.jsx'
import emulogs from './emulogs.jsx'
import devops from './devops.jsx'

const SERVICES = [ec2, lambda, elb, asg, s3, rds, dynamodb, vpc, ...edge, ...integration, ...messaging, cloudwatch, iamusers, ...secrets, ...platform, ...devops, emulogs]
export default SERVICES
