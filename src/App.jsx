import React, { createContext, useCallback, useContext, useEffect, useState } from 'react'
import AppLayout from '@cloudscape-design/components/app-layout'
import TopNavigation from '@cloudscape-design/components/top-navigation'
import SideNavigation from '@cloudscape-design/components/side-navigation'
import Flashbar from '@cloudscape-design/components/flashbar'
import HelpPanel from '@cloudscape-design/components/help-panel'
import { status } from './api.js'
import Home from './pages/Home.jsx'
import Instances from './pages/Instances.jsx'
import LaunchInstance from './pages/LaunchInstance.jsx'
import Buckets from './pages/Buckets.jsx'
import BucketObjects from './pages/BucketObjects.jsx'
import Network from './pages/Network.jsx'
import CreateVpc from './pages/CreateVpc.jsx'
import Roles from './pages/Roles.jsx'
import CreateRole from './pages/CreateRole.jsx'
import RoleDetail from './pages/RoleDetail.jsx'
import Policies from './pages/Policies.jsx'
import InstanceDetail from './pages/InstanceDetail.jsx'
import PolicyEditor from './pages/PolicyEditor.jsx'
import SERVICES from './services/index.js'

// --- tiny hash router: #/ec2, #/s3/my-bucket ...
const currentPath = () => window.location.hash.replace(/^#/, '') || '/'
export const go = (path) => {
  window.location.hash = path
}
function usePath() {
  const [path, setPath] = useState(currentPath())
  useEffect(() => {
    const onChange = () => setPath(currentPath())
    window.addEventListener('hashchange', onChange)
    return () => window.removeEventListener('hashchange', onChange)
  }, [])
  return path
}

// --- "Recently visited" on the dashboard (kept in this browser only)
const RECENT_KEY = 'practice-console-recent'
const TITLES = { '/ec2': 'EC2 instances', '/ec2/launch': 'Launch instance', '/s3': 'S3 buckets', '/vpc': 'VPCs and subnets', '/vpc/create': 'Create VPC', '/iam/roles': 'IAM roles', '/iam/roles/create': 'Create role', '/iam/policies': 'IAM policies', '/iam/policies/create': 'Create policy' }
function registryRoute(path) {
  for (const svc of SERVICES) {
    for (const r of svc.routes) {
      const m = path.match(r.match)
      if (m) return { r, m }
    }
  }
  return null
}
const titleFor = (path) =>
  TITLES[path] ||
  (() => {
    const hit = registryRoute(path)
    return hit?.r.title ? (typeof hit.r.title === 'function' ? hit.r.title(hit.m) : hit.r.title) : null
  })() ||
  (path.startsWith('/ec2/i-') ? `EC2: ${path.slice(5)}` : path.startsWith('/s3/') ? `S3: ${decodeURIComponent(path.slice(4))}` : path.startsWith('/iam/roles/') ? `IAM role: ${decodeURIComponent(path.slice(11))}` : null)
export function recentPages() {
  try {
    return JSON.parse(localStorage.getItem(RECENT_KEY)) || []
  } catch {
    return []
  }
}
function remember(path) {
  const title = titleFor(path)
  if (!title) return
  try {
    const list = [{ path, title }, ...recentPages().filter((r) => r.path !== path)].slice(0, 6)
    localStorage.setItem(RECENT_KEY, JSON.stringify(list))
  } catch {}
}

// --- page-level messages (the green/red bars at the top)
const NotifyContext = createContext(() => {})
export const useNotify = () => useContext(NotifyContext)

// Each page can set the "Exam notes" side panel.
const HelpContext = createContext(() => {})
export const useHelp = (title, body) => {
  const setHelp = useContext(HelpContext)
  useEffect(() => {
    if (!title) return undefined
    setHelp({ title, body })
    return () => setHelp(null)
  }, [title])
}

// Side navigation: sections in console order, filled from the base pages and the service registry.
const SECTIONS = ['Compute', 'Containers', 'Storage', 'Database', 'Networking and content delivery', 'Application integration', 'Management and governance', 'Security, identity']
const BASE = {
  Compute: [
    { type: 'link', text: 'EC2 instances', href: '#/ec2' },
    { type: 'link', text: 'Launch instance', href: '#/ec2/launch' }
  ],
  Storage: [{ type: 'link', text: 'S3 buckets', href: '#/s3' }],
  'Networking and content delivery': [
    { type: 'link', text: 'VPCs and subnets', href: '#/vpc' },
    { type: 'link', text: 'Create VPC', href: '#/vpc/create' }
  ],
  'Security, identity': [
    { type: 'link', text: 'IAM roles', href: '#/iam/roles' },
    { type: 'link', text: 'Create role', href: '#/iam/roles/create' },
    { type: 'link', text: 'IAM policies', href: '#/iam/policies' },
    { type: 'link', text: 'Create policy', href: '#/iam/policies/create' }
  ]
}
const NAV = [
  { type: 'link', text: 'Console home', href: '#/' },
  ...SECTIONS.map((section) => {
    const items = [...(BASE[section] || [])]
    for (const svc of SERVICES.filter((x) => x.section === section)) {
      if (svc.group) items.push({ type: 'expandable-link-group', text: svc.group, href: svc.nav[0].href, items: svc.nav.map((n) => ({ type: 'link', ...n })) })
      else items.push(...svc.nav.map((n) => ({ type: 'link', ...n })))
    }
    return { type: 'section', text: section, defaultExpanded: section !== 'Containers' && section !== 'Management and governance', items }
  }).filter((s) => s.items.length)
]

function route(path) {
  const hit = registryRoute(path)
  if (hit) return { page: <React.Fragment key={path}>{hit.r.render(hit.m, path)}</React.Fragment>, nav: hit.r.nav || `#${path}`, type: hit.r.type || 'default' }
  if (path === '/ec2') return { page: <Instances />, nav: '#/ec2', type: 'table' }
  if (path.split('?')[0] === '/ec2/launch') return { page: <LaunchInstance />, nav: '#/ec2/launch', type: 'wizard' }
  if (path.startsWith('/ec2/i-')) return { page: <InstanceDetail key={path} id={path.slice(5)} />, nav: '#/ec2', type: 'default' }
  if (path === '/s3') return { page: <Buckets />, nav: '#/s3', type: 'table' }
  if (path.startsWith('/s3/')) return { page: <BucketObjects bucket={decodeURIComponent(path.slice(4))} />, nav: '#/s3', type: 'table' }
  if (path === '/vpc/create') return { page: <CreateVpc />, nav: '#/vpc/create', type: 'form' }
  if (path.startsWith('/iam/policies/create')) {
    const from = new URLSearchParams(path.split('?')[1] || '').get('from') || undefined
    return { page: <PolicyEditor key={path} from={from} />, nav: '#/iam/policies/create', type: 'default' }
  }
  if (path.startsWith('/iam/policies/')) return { page: <PolicyEditor key={path} name={decodeURIComponent(path.slice(14))} />, nav: '#/iam/policies', type: 'default' }
  if (path === '/iam/policies') return { page: <Policies />, nav: '#/iam/policies', type: 'table' }
  if (path === '/iam/roles/create') return { page: <CreateRole />, nav: '#/iam/roles/create', type: 'wizard' }
  if (path.startsWith('/iam/roles/')) return { page: <RoleDetail key={path} name={decodeURIComponent(path.slice(11))} />, nav: '#/iam/roles', type: 'default' }
  if (path === '/iam/roles') return { page: <Roles />, nav: '#/iam/roles', type: 'table' }
  if (path === '/vpc') return { page: <Network />, nav: '#/vpc', type: 'table' }
  return { page: <Home />, nav: '#/', type: 'dashboard' }
}

export default function App() {
  const path = usePath()
  const [flashes, setFlashes] = useState([])
  const [help, setHelp] = useState(null)
  const [toolsOpen, setToolsOpen] = useState(false)
  const [emu, setEmu] = useState(null)

  const notify = useCallback((type, content) => {
    const id = String(Date.now() + Math.random())
    const dismiss = () => setFlashes((list) => list.filter((f) => f.id !== id))
    setFlashes((list) => [{ id, type, content, dismissible: true, onDismiss: dismiss }, ...list].slice(0, 3))
    if (type === 'success') setTimeout(dismiss, 6000)
  }, [])

  useEffect(() => {
    status().then(setEmu)
    remember(path)
  }, [path])

  const current = route(path)
  const down = emu && !emu.ok

  return (
    <NotifyContext.Provider value={notify}>
      <HelpContext.Provider value={setHelp}>
        <div id="top-nav">
          <TopNavigation
            identity={{ href: '#/', title: 'Practice Console' }}
            utilities={[
              { type: 'button', text: 'Local emulator, not real AWS', iconName: 'status-info', disableUtilityCollapse: true },
              { type: 'button', text: down ? 'Emulator offline' : 'Account 000000000000 · us-east-1', iconName: down ? 'status-negative' : 'status-positive' }
            ]}
          />
        </div>
        <AppLayout
          headerSelector="#top-nav"
          contentType={current.type}
          navigation={<SideNavigation header={{ href: '#/', text: 'Services' }} activeHref={current.nav} items={NAV} />}
          notifications={
            <Flashbar
              items={[
                ...(down ? [{ id: 'down', type: 'error', header: 'Emulator offline', content: emu.message }] : []),
                ...flashes
              ]}
            />
          }
          tools={help ? <HelpPanel header={<h2>{help.title}</h2>}>{help.body}</HelpPanel> : undefined}
          toolsHide={!help}
          toolsOpen={toolsOpen}
          onToolsChange={({ detail }) => setToolsOpen(detail.open)}
          content={current.page}
        />
      </HelpContext.Provider>
    </NotifyContext.Provider>
  )
}
