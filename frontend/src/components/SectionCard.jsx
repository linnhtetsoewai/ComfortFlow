export default function SectionCard({ title, subtitle, children, className = '' }) {
  return (
    <section className={`rounded-3xl border border-white/10 bg-white/5 p-5 shadow-glow backdrop-blur-xl ${className}`}>
      <div className="mb-4 flex items-end justify-between gap-4">
        <div>
          <h2 className="text-sm font-semibold uppercase tracking-[0.24em] text-slate-300">{title}</h2>
          {subtitle ? <p className="mt-1 text-sm text-slate-400">{subtitle}</p> : null}
        </div>
      </div>
      {children}
    </section>
  )
}

