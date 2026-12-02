// Live view of the local emulator's own log (~/aws-emu/emulator.log): every state-changing call it audited.
import React, { useEffect, useRef, useState } from 'react'
import SpaceBetween from '@cloudscape-design/components/space-between'
import Header from '@cloudscape-design/components/header'
import Table from '@cloudscape-design/components/table'
import Toggle from '@cloudscape-design/components/toggle'
import Input from '@cloudscape-design/components/input'
import Badge from '@cloudscape-design/components/badge'
import Box from '@cloudscape-design/components/box'
import Button from '@cloudscape-design/components/button'
import SegmentedControl from '@cloudscape-design/components/segmented-control'

const color = { ERROR: 'red', WARN: 'severity-medium', INFO: 'blue', DEBUG: 'grey' }
const service = (target) => {
  const m = /service_com_amazonaws_([a-z0-9]+)/.exec(target || '')
  return m ? m[1] : target === 'emulator::audit' ? 'audit' : (target || '').split('::')[0]
}

function EmulatorLogs() {
  const [entries, setEntries] = useState([])
  const [live, setLive] = useState(true)
  const [text, setText] = useState('')
  const [level, setLevel] = useState('all')
  const [err, setErr] = useState('')
  const timer = useRef(null)
  const load = async () => {
    try {
      const r = await fetch('/api/emulator-log').then((x) => x.json())
      if (r.error) throw new Error(r.error.message)
      setEntries(r.entries.map((e, i) => ({ ...e, id: `${e.time}-${i}` })).reverse())
      setErr('')
    } catch (e) { setErr(e.message) }
  }
  useEffect(() => { load() }, [])
  useEffect(() => {
    clearInterval(timer.current)
    if (live) timer.current = setInterval(load, 2000)
    return () => clearInterval(timer.current)
  }, [live])
  const q = text.toLowerCase()
  const shown = entries.filter((e) => (level === 'all' || (level === 'audit' ? e.target === 'emulator::audit' : e.level === 'WARN' || e.level === 'ERROR')) && (!q || JSON.stringify(e).toLowerCase().includes(q)))
  return (
    <div style={{ display: 'grid', gap: 20 }}>
      <Header variant="h1" description="What the local emulator itself logged: each state-changing API call it audited, plus warnings and errors. Newest first. Read from ~/aws-emu/emulator.log.">Emulator logs</Header>
      {err && <Box color="text-status-error">{err}</Box>}
      <Table
        items={shown} trackBy="id" wrapLines variant="full-page" stickyHeader
        header={<Header counter={`(${shown.length})`} actions={<SpaceBetween direction="horizontal" size="s"><Toggle checked={live} onChange={({ detail }) => setLive(detail.checked)}>Live (every 2 s)</Toggle><Button iconName="refresh" ariaLabel="Refresh" onClick={load} /></SpaceBetween>}>Log entries</Header>}
        filter={<SpaceBetween direction="horizontal" size="s"><Input type="search" value={text} onChange={({ detail }) => setText(detail.value)} placeholder="Filter: operation, service, outcome…" /><SegmentedControl selectedId={level} onChange={({ detail }) => setLevel(detail.selectedId)} options={[{ id: 'all', text: 'All' }, { id: 'audit', text: 'Audit (changes)' }, { id: 'warn', text: 'Warnings and errors' }]} /></SpaceBetween>}
        columnDefinitions={[
          { id: 't', header: 'Time', cell: (e) => (e.time ? new Date(e.time).toLocaleTimeString() : '') },
          { id: 'l', header: 'Level', cell: (e) => <Badge color={color[e.level] || 'grey'}>{e.level}</Badge> },
          { id: 's', header: 'Source', cell: (e) => service(e.target) },
          { id: 'o', header: 'Operation', cell: (e) => <b>{e.op}</b> },
          { id: 'r', header: 'Outcome', cell: (e) => e.outcome },
          { id: 'm', header: 'Message', cell: (e) => { const { message, operation, outcome, akid, presented_access_key_id, ...rest } = e.fields || {}; const extra = Object.entries(rest).map(([k, v]) => `${k}=${typeof v === 'object' ? JSON.stringify(v) : v}`).join(' '); return <span>{e.message}{extra && <Box variant="small" color="text-body-secondary">{extra}</Box>}</span> } }
        ]}
        empty={<Box textAlign="center">No log entries</Box>}
      />
    </div>
  )
}

export default { id: 'emulogs', section: 'Management and governance', group: 'Emulator', nav: [{ text: 'Emulator logs', href: '#/emulator-logs' }], routes: [{ match: /^\/emulator-logs$/, render: () => <EmulatorLogs />, nav: '#/emulator-logs', type: 'default', title: 'Emulator logs' }] }
