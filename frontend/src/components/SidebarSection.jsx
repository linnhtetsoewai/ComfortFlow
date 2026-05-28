import { useState } from 'react'

export default function SidebarSection({ title, children, defaultCollapsed = false }) {
  const [collapsed, setCollapsed] = useState(defaultCollapsed)

  return (
    <section className={`section ${collapsed ? 'sec-collapsed' : ''}`}>
      <div className="stitle" onClick={() => setCollapsed((value) => !value)}>
        <span>{title}</span>
        <span className="sv-chevron">{collapsed ? '▸' : '▾'}</span>
      </div>
      <div className="sec-body">{children}</div>
    </section>
  )
}

