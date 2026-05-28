import { useEffect, useRef } from 'react'
import L from 'leaflet'
import 'leaflet/dist/leaflet.css'

const locationIcon = L.divIcon({
  className: 'location-pin-icon',
  html: `
    <svg width="34" height="42" viewBox="0 0 34 42" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">
      <path d="M17 1.5C11.2 1.5 6.5 6.2 6.5 12c0 7.9 10.5 27.8 10.5 27.8S27.5 19.9 27.5 12c0-5.8-4.7-10.5-10.5-10.5z" fill="#3b82f6" stroke="#1d4ed8" stroke-width="1.5"/>
      <circle cx="17" cy="12" r="4.6" fill="#ffffff"/>
    </svg>
  `,
  iconSize: [34, 42],
  iconAnchor: [17, 40],
  popupAnchor: [0, -38],
})

export default function LocationPickerModal({ open, pickedLocation, onPick, onClose, onConfirm }) {
  const mapRef = useRef(null)
  const containerRef = useRef(null)

  useEffect(() => {
    if (!open || !containerRef.current) {
      return undefined
    }

    const map = L.map(containerRef.current, {
      zoomControl: true,
      attributionControl: true,
    }).setView([pickedLocation.lat, pickedLocation.lon], 14)

    L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
      maxZoom: 19,
      attribution: '&copy; OSM',
    }).addTo(map)

    const marker = L.marker([pickedLocation.lat, pickedLocation.lon], {
      draggable: false,
      icon: locationIcon,
    }).addTo(map)

    const handleClick = (event) => {
      const { lat, lng } = event.latlng
      onPick({ lat, lon: lng })
      marker.setLatLng([lat, lng])
    }

    map.on('click', handleClick)
    requestAnimationFrame(() => map.invalidateSize())

    mapRef.current = map

    return () => {
      map.off('click', handleClick)
      map.remove()
      mapRef.current = null
    }
  }, [open, onPick, pickedLocation.lat, pickedLocation.lon])

  useEffect(() => {
    if (!open || !mapRef.current) {
      return
    }

    mapRef.current.setView([pickedLocation.lat, pickedLocation.lon], mapRef.current.getZoom(), {
      animate: false,
    })
  }, [open, pickedLocation.lat, pickedLocation.lon])

  if (!open) {
    return null
  }

  return (
    <div className="modal-overlay open" role="dialog" aria-modal="true" aria-label="Pick Project Location">
      <div className="modal">
        <div className="modal-head">
          <h3>📍 Pick Project Location</h3>
          <button className="modal-close" type="button" onClick={onClose} aria-label="Close location picker">
            ×
          </button>
        </div>
        <div ref={containerRef} className="location-map" />
        <div className="modal-foot">
          <div className="cdsp">
            <strong>{pickedLocation.lat.toFixed(4)}N, {pickedLocation.lon.toFixed(4)}E</strong>
          </div>
          <button className="btn-p location-confirm-btn" type="button" onClick={onConfirm}>
            Confirm Location
          </button>
        </div>
      </div>
    </div>
  )
}
