import { motion } from 'framer-motion'

export default function FlowRibbon() {
  return (
    <div className="relative overflow-hidden rounded-3xl border border-white/10 bg-slate-950/35 p-5">
      <div className="mb-3 flex items-center justify-between">
        <div>
          <h3 className="text-sm font-semibold uppercase tracking-[0.24em] text-slate-300">Comfort Flow</h3>
          <p className="text-sm text-slate-400">Animated interpretation layer for walkability and refuge detection.</p>
        </div>
        <div className="rounded-full border border-white/10 bg-white/5 px-3 py-1 text-xs text-slate-300">streaming</div>
      </div>
      <div className="relative h-28 overflow-hidden rounded-2xl bg-[linear-gradient(90deg,rgba(15,23,42,1),rgba(8,15,26,1))]">
        <motion.div
          className="absolute inset-0"
          style={{
            background:
              'radial-gradient(circle at 20% 50%, rgba(34,197,94,0.24), transparent 18%), radial-gradient(circle at 45% 35%, rgba(56,189,248,0.2), transparent 16%), radial-gradient(circle at 70% 60%, rgba(255,183,3,0.18), transparent 17%), radial-gradient(circle at 85% 40%, rgba(255,93,58,0.18), transparent 14%)',
          }}
          animate={{ x: [0, 24, 0], opacity: [0.85, 1, 0.85] }}
          transition={{ duration: 6, repeat: Infinity, ease: 'easeInOut' }}
        />
        <motion.div
          className="absolute left-0 right-0 top-1/2 h-px bg-gradient-to-r from-transparent via-cyan-300 to-transparent"
          animate={{ opacity: [0.3, 0.9, 0.3], scaleX: [0.96, 1.03, 0.96] }}
          transition={{ duration: 5, repeat: Infinity, ease: 'easeInOut' }}
        />
      </div>
    </div>
  )
}

