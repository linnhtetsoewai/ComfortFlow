import { useEffect, useRef } from 'react'
import * as THREE from 'three'

export default function ClimateBackdrop() {
  const ref = useRef(null)

  useEffect(() => {
    const container = ref.current
    if (!container) return undefined

    const scene = new THREE.Scene()
    const camera = new THREE.PerspectiveCamera(50, container.clientWidth / container.clientHeight, 0.1, 100)
    camera.position.z = 7

    const renderer = new THREE.WebGLRenderer({ alpha: true, antialias: true })
    renderer.setSize(container.clientWidth, container.clientHeight)
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2))
    container.appendChild(renderer.domElement)

    const geometry = new THREE.BufferGeometry()
    const positions = []
    const colors = []
    const particleCount = 500
    for (let i = 0; i < particleCount; i += 1) {
      positions.push((Math.random() - 0.5) * 20, (Math.random() - 0.5) * 10, (Math.random() - 0.5) * 12)
      const t = Math.random()
      colors.push(0.1 + t * 0.3, 0.6 + t * 0.3, 1)
    }
    geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3))
    geometry.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3))

    const material = new THREE.PointsMaterial({
      size: 0.06,
      vertexColors: true,
      transparent: true,
      opacity: 0.7,
      depthWrite: false,
    })
    const points = new THREE.Points(geometry, material)
    scene.add(points)

    const ring = new THREE.Mesh(
      new THREE.TorusGeometry(2.8, 0.03, 10, 140),
      new THREE.MeshBasicMaterial({ color: 0x38bdf8, transparent: true, opacity: 0.22 }),
    )
    ring.rotation.x = Math.PI / 2.8
    scene.add(ring)

    let frame = 0
    const animate = () => {
      frame += 1
      points.rotation.y += 0.0015
      points.rotation.x = Math.sin(frame * 0.003) * 0.08
      ring.rotation.z += 0.002
      renderer.render(scene, camera)
      animationHandle = requestAnimationFrame(animate)
    }
    let animationHandle = requestAnimationFrame(animate)

    const onResize = () => {
      camera.aspect = container.clientWidth / container.clientHeight
      camera.updateProjectionMatrix()
      renderer.setSize(container.clientWidth, container.clientHeight)
    }
    window.addEventListener('resize', onResize)

    return () => {
      window.removeEventListener('resize', onResize)
      cancelAnimationFrame(animationHandle)
      geometry.dispose()
      material.dispose()
      ring.geometry.dispose()
      ;[...(container.querySelectorAll('canvas') || [])].forEach((canvas) => canvas.remove())
      renderer.dispose()
    }
  }, [])

  return <div ref={ref} className="pointer-events-none absolute inset-0 opacity-90" />
}

