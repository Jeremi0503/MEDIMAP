import { title } from './utils'
import { useState, useEffect, useRef, useEffectEvent } from 'react'
import { Link } from 'react-router'
import { ScanBarcode } from 'lucide-react'
import { request, useWrite, type Stock } from './api'
import { type Context } from './tools'

type Entry = {
  product: Stock
  code: string
  factor: number
  qty: number
  label: string
}
export function Capture({
  root,
  onScan,
}: {
  root: string
  onScan: (item: Entry) => void
}) {
  const video = useRef<HTMLVideoElement>(null),
    [enabled, setEnabled] = useState(false),
    [devices, setDevices] = useState<MediaDeviceInfo[]>([]),
    [device, setDevice] = useState(''),
    [message, say] = useState(''),
    seen = useRef(new Set<string>()),
    last = useRef('')
  async function scan(value: string) {
    const code = value.trim()
    if (!code || code.length > 80) {
      say('Use a barcode up to 80 characters.')
      return
    }
    if (seen.current.has(code)) {
      say('Already scanned. Change the quantity or reset scans.')
      return
    }
    seen.current.add(code)
    try {
      const [product] = await request<Stock[]>(
        root + '/reports?barcode=' + encodeURIComponent(code),
      )
      const pack = product?.packages.find((p) => p.barcode === code)
      if (!product || !pack) {
        say(
          'Unknown barcode. Ask a manager to link verified packaging in Inventory.',
        )
        return
      }
      onScan({
        product,
        code,
        qty: 1,
        factor: pack.factor,
        label: pack.packaging,
      })
      say(
        'Matched ' +
          title(product) +
          ' · ' +
          pack.packaging +
          ' × ' +
          pack.factor,
      )
    } catch {
      seen.current.delete(code)
      say('Lookup failed. Check your connection and try again.')
    }
  }
  const decoded = useEffectEvent((code: string) => {
    if (last.current !== code) {
      last.current = code
      void scan(code)
    }
  })
  useEffect(() => {
    if (!enabled) return
    let stopped = false,
      controls: { stop: () => void } | undefined
    async function start() {
      try {
        const { BrowserMultiFormatReader } = await import('@zxing/browser')
        if (stopped || !video.current) return
        controls = await new BrowserMultiFormatReader().decodeFromVideoDevice(
          device || undefined,
          video.current,
          (result) => {
            if (!stopped && result) decoded(result.getText())
          },
        )
        if (stopped) {
          controls.stop()
          return
        }
        setDevices(await BrowserMultiFormatReader.listVideoInputDevices())
      } catch {
        if (!stopped) {
          say(
            'Camera unavailable. Use HTTPS or localhost and allow camera access, or enter a code below.',
          )
          setEnabled(false)
        }
      }
    }
    const pause = () => {
      if (document.hidden) {
        setEnabled(false)
        say('Camera paused. Start camera to resume.')
      }
    }
    document.addEventListener('visibilitychange', pause)
    void start()
    return () => {
      document.removeEventListener('visibilitychange', pause)
      stopped = true
      controls?.stop()
    }
  }, [enabled, device])
  return (
    <section className="capture">
      <div className="ws-tools">
        <button type="button" onClick={() => setEnabled(!enabled)}>
          <ScanBarcode size={18} />
          {enabled ? 'Stop camera' : 'Start camera'}
        </button>
        {enabled && (
          <label>
            Camera
            <select value={device} onChange={(e) => setDevice(e.target.value)}>
              <option value="">Automatic</option>
              {devices.map((d, i) => (
                <option key={d.deviceId} value={d.deviceId}>
                  {d.label || 'Camera ' + (i + 1)}
                </option>
              ))}
            </select>
          </label>
        )}
      </div>
      {enabled && (
        <video muted playsInline ref={video} aria-label="Barcode preview" />
      )}
      <form
        className="ws-tools"
        onSubmit={(e) => {
          e.preventDefault()
          const input = e.currentTarget.elements.namedItem(
            'code',
          ) as HTMLInputElement
          void scan(input.value)
          input.value = ''
          input.focus()
        }}
      >
        <label>
          Barcode · USB or manual
          <input
            name="code"
            autoComplete="off"
            required
            maxLength={80}
            placeholder="Scan or type, then Enter"
          />
        </label>
        <button>Look up</button>
        <button
          type="button"
          onClick={() => {
            seen.current.clear()
            last.current = ''
            say('Ready for another scan.')
          }}
        >
          Reset scans
        </button>
      </form>
      <p role="status">{message}</p>
    </section>
  )
}
export function Scanner({ root, site }: Context) {
  const [items, set] = useState<Entry[]>([]),
    [mode, change] = useState('search'),
    write = useWrite()
  return (
    <>
      <section className="surface">
        <div className="ws-tools">
          <label>
            Scan mode
            <select value={mode} onChange={(e) => change(e.target.value)}>
              <option value="search">Search inventory</option>
              {site.can_adjust && (
                <>
                  <option value="delivery">Receive packages</option>
                  <option value="outgoing">Record outgoing</option>
                </>
              )}
            </select>
          </label>
          <small>
            Continuous scanning · one entry per product. Check the conversion
            before saving.
          </small>
        </div>
        <Capture
          root={root}
          onScan={(item) =>
            set((current) =>
              current.some(
                (i) => i.product.product_id === item.product.product_id,
              )
                ? current
                : [...current, item],
            )
          }
        />
      </section>
      {items.map(({ product: p, code, qty, factor, label }) => (
        <article className="stock-row" key={code}>
          <div>
            <Link to={'/pharmacy/inventory?q=' + encodeURIComponent(code)}>
              {title(p)}
            </Link>
            <small>
              {code} · {label} × {factor} {p.unit ?? 'units'} ·{' '}
              {p.tracking_enabled ? p.quantity : 'Manual'} on file
            </small>
          </div>
          {mode !== 'search' && (
            <>
              <label>
                Packages
                <input
                  type="number"
                  min={1}
                  value={qty || ''}
                  onChange={(e) =>
                    set(
                      items.map((i) =>
                        i.code === code
                          ? { ...i, qty: Number(e.target.value) }
                          : i,
                      ),
                    )
                  }
                />
              </label>
              <strong>
                {qty * factor} {p.unit ?? 'units'}
              </strong>
            </>
          )}
          <button onClick={() => set(items.filter((i) => i.code !== code))}>
            Remove
          </button>
        </article>
      ))}
      {mode !== 'search' && items.length > 0 && (
        <>
          <p>
            Enable quantity tracking first. Receive batch-tracked items through
            Batch Management. Outgoing stock uses earliest expiry first.
          </p>
          <button
            className="commit"
            disabled={
              write.isPending ||
              items.length > 100 ||
              items.some(
                (i) =>
                  !Number.isInteger(i.qty) ||
                  i.qty < 1 ||
                  !i.product.tracking_enabled ||
                  (i.product.batched && mode === 'delivery'),
              )
            }
            onClick={() => {
              if (
                confirm(
                  'Confirm the displayed package conversions for ' +
                    items.length +
                    ' items?',
                )
              )
                write.mutate(
                  {
                    path: root + '/stock/adjust',
                    method: 'POST',
                    body: {
                      items: items.map((i) => ({
                        product_id: i.product.product_id,
                        expected_version: i.product.version,
                        kind: mode,
                        reason: 'Barcode scan',
                        barcode: i.code,
                        amount: i.qty,
                      })),
                    },
                  },
                  { onSuccess: () => set([]) },
                )
            }}
          >
            Confirm {mode}
          </button>
        </>
      )}
      {write.error && <p role="alert">{write.error.message}</p>}
      {write.isSuccess && (
        <p role="status">Stock recorded. Reset scans to reuse a barcode.</p>
      )}
    </>
  )
}
