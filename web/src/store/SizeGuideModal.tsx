import { useState } from 'react'
import { Modal } from '../components/ui'

type ChartKey = 'tee' | 'longsleeve' | 'sweatshirt' | 'hoodie'

interface ChartRow {
  size: string
  length: string
  chest: string
  height: string
  weight: string
}

interface ChartGroup {
  category: 'Adult' | 'Youth'
  rows: ChartRow[]
}

interface ChartSpec {
  key: ChartKey
  tabLabel: string
  title: string
  note?: string
  groups: ChartGroup[]
}

const CHARTS: ChartSpec[] = [
  {
    key: 'tee',
    tabLabel: 'T-Shirt',
    title: 'T-SHIRT',
    groups: [
      {
        category: 'Adult',
        rows: [
          { size: 'XS', length: '26', chest: '22.5', height: '150–160', weight: '40–50' },
          { size: 'S', length: '26.75', chest: '23.25', height: '155–165', weight: '45–55' },
          { size: 'M', length: '27.5', chest: '24', height: '165–172', weight: '55–65' },
          { size: 'L', length: '28.25', chest: '24.75', height: '172–180', weight: '65–78' },
          { size: 'XL', length: '29', chest: '25.5', height: '179–188', weight: '75–91' },
          { size: '2XL', length: '29.75', chest: '26.25', height: '186–196', weight: '85–104' },
          { size: '3XL', length: '30.5', chest: '27', height: '193–204', weight: '95–117' },
        ],
      },
      {
        category: 'Youth',
        rows: [
          { size: 'S', length: '19.91', chest: '20.4', height: '125–135', weight: '20–30' },
          { size: 'M', length: '21.81', chest: '21.6', height: '135–145', weight: '30–40' },
          { size: 'L', length: '23.71', chest: '22.8', height: '145–155', weight: '40–50' },
        ],
      },
    ],
  },
  {
    key: 'longsleeve',
    tabLabel: 'Long Sleeve',
    title: 'LONG SLEEVE',
    groups: [
      {
        category: 'Adult',
        rows: [
          { size: 'XS', length: '27', chest: '16', height: '145–158', weight: '35–45' },
          { size: 'S', length: '28', chest: '18', height: '155–165', weight: '45–55' },
          { size: 'M', length: '29', chest: '20', height: '165–172', weight: '55–65' },
          { size: 'L', length: '30', chest: '22', height: '172–180', weight: '65–75' },
          { size: 'XL', length: '31', chest: '24', height: '180–187', weight: '75–88' },
          { size: '2XL', length: '32', chest: '26', height: '185–192', weight: '88–102' },
          { size: '3XL', length: '33', chest: '28', height: '190–198', weight: '102–118' },
        ],
      },
      {
        category: 'Youth',
        rows: [
          { size: 'S', length: '21', chest: '17', height: '125–135', weight: '20–30' },
          { size: 'M', length: '23', chest: '18', height: '135–145', weight: '30–40' },
          { size: 'L', length: '25', chest: '19', height: '145–155', weight: '40–50' },
        ],
      },
    ],
  },
  {
    key: 'sweatshirt',
    tabLabel: 'Sweatshirt',
    title: 'SWEATSHIRT',
    groups: [
      {
        category: 'Adult',
        rows: [
          { size: 'XS', length: '26', chest: '18', height: '145–158', weight: '35–45' },
          { size: 'S', length: '27', chest: '20', height: '155–165', weight: '45–55' },
          { size: 'M', length: '28', chest: '22', height: '165–172', weight: '55–65' },
          { size: 'L', length: '29', chest: '24', height: '172–180', weight: '65–75' },
          { size: 'XL', length: '30', chest: '26', height: '180–187', weight: '75–88' },
          { size: '2XL', length: '31', chest: '28', height: '185–192', weight: '88–102' },
          { size: '3XL', length: '32', chest: '30', height: '190–198', weight: '102–118' },
        ],
      },
      {
        category: 'Youth',
        rows: [
          { size: 'S', length: '21', chest: '17', height: '125–135', weight: '20–30' },
          { size: 'M', length: '22.5', chest: '18', height: '135–145', weight: '30–40' },
          { size: 'L', length: '24', chest: '19', height: '145–155', weight: '40–50' },
        ],
      },
    ],
  },
  {
    key: 'hoodie',
    tabLabel: 'Hoodie',
    title: 'HOODIE',
    groups: [
      {
        category: 'Adult',
        rows: [
          { size: 'XS', length: '26', chest: '18', height: '145–158', weight: '35–45' },
          { size: 'S', length: '27', chest: '20', height: '155–165', weight: '45–55' },
          { size: 'M', length: '28', chest: '22', height: '165–172', weight: '55–65' },
          { size: 'L', length: '29', chest: '24', height: '172–180', weight: '65–75' },
          { size: 'XL', length: '30', chest: '26', height: '180–187', weight: '75–88' },
          { size: '2XL', length: '31', chest: '28', height: '185–192', weight: '88–102' },
          { size: '3XL', length: '32', chest: '30', height: '190–198', weight: '102–118' },
        ],
      },
      {
        category: 'Youth',
        rows: [
          { size: 'S', length: '21', chest: '17', height: '125–135', weight: '20–30' },
          { size: 'M', length: '22.5', chest: '18', height: '135–145', weight: '30–40' },
          { size: 'L', length: '24', chest: '19', height: '145–155', weight: '40–50' },
        ],
      },
    ],
  },
]

function detectInitialChart(productName: string, productType: string): ChartKey {
  const hay = `${productName} ${productType}`.toLowerCase()
  if (hay.includes('hoodie')) return 'hoodie'
  if (hay.includes('sweatshirt') || hay.includes('crew')) return 'sweatshirt'
  if (hay.includes('long sleeve') || hay.includes('longsleeve') || hay.includes('long_sleeve')) return 'longsleeve'
  return 'tee'
}

function GarmentDiagram({ kind }: { kind: ChartKey }) {
  const isHoodie = kind === 'hoodie'
  const isLong = kind === 'longsleeve' || kind === 'sweatshirt' || kind === 'hoodie'

  return (
    <div className="sg-diagram" aria-hidden="true">
      <svg viewBox="0 0 220 210" width="100%" height="100%">
        {isHoodie && (
          <path
            d="M84 30 C84 14, 136 14, 136 30 L142 46 L78 46 Z"
            fill="#141414"
          />
        )}
        {isLong ? (
          <path
            d="M74 36 L44 48 L14 146 L34 154 L56 86 L56 184 L164 184 L164 86 L186 154 L206 146 L176 48 L146 36 C138 48, 82 48, 74 36 Z"
            fill="#111111"
          />
        ) : (
          <path
            d="M76 34 L40 46 L18 86 L46 98 L56 80 L56 184 L164 184 L164 80 L174 98 L202 86 L180 46 L144 34 C136 46, 84 46, 76 34 Z"
            fill="#111111"
          />
        )}
        <path d="M78 35 C92 48, 128 48, 142 35" fill="none" stroke="#2c2c2c" strokeWidth="3" strokeLinecap="round" />
        {isHoodie && (
          <path d="M74 134 L146 134 L152 168 L68 168 Z" fill="#1b1b1b" stroke="#2b2b2b" strokeWidth="1.5" />
        )}
        <line x1="56" y1="88" x2="164" y2="88" stroke="#ffffff" strokeWidth="1.5" strokeDasharray="4 4" />
        <text x="86" y="102" fill="#ffffff" fontSize="9.5" fontWeight="600" textAnchor="middle">Chest Width</text>

        <line x1="130" y1="38" x2="130" y2="184" stroke="#ffffff" strokeWidth="1.5" strokeDasharray="4 4" />
        <text x="138" y="140" fill="#ffffff" fontSize="9.5" fontWeight="600" transform="rotate(90 138 140)" textAnchor="middle">
          Body Length
        </text>
      </svg>
    </div>
  )
}

export default function SizeGuideModal({
  productName,
  productType,
  selectedSize,
  selectedAge,
  onClose,
}: {
  productName: string
  productType: string
  selectedSize?: string
  selectedAge?: string
  onClose: () => void
}) {
  const [activeKey, setActiveKey] = useState<ChartKey>(() => detectInitialChart(productName, productType))
  const spec = CHARTS.find((c) => c.key === activeKey) ?? CHARTS[0]

  return (
    <Modal title="Size guide" closeLabel="Close" onClose={onClose} wide>
      <div className="sg-wrap">
        <p className="sg-banner">
          Garment measurements are in inches; height (cm) and weight (kg) are recommended fit ranges. Sizes may vary up to 1 inch due to manual measurement.
        </p>

        <div className="sg-tabs" role="tablist" aria-label="Garment styles">
          {CHARTS.map((c) => (
            <button
              key={c.key}
              type="button"
              role="tab"
              aria-selected={c.key === activeKey}
              className={`sg-tab ${c.key === activeKey ? 'is-on' : ''}`}
              onClick={() => setActiveKey(c.key)}
            >
              {c.tabLabel}
            </button>
          ))}
        </div>

        <div className="sg-section">
          <div className="sg-left">
            <GarmentDiagram kind={spec.key} />
            <div className="sg-unit-hint">Compare flat measurements with a garment you already own.</div>
          </div>

          <div className="sg-right">
            <h3 className="sg-title">{spec.title}</h3>
            <div className="sg-grid-wrap" tabIndex={0} role="region" aria-label={spec.title}>
              <div className="sg-thead">
                <div>Style</div>
                <div>Size</div>
                <div>Body Length (in)</div>
                <div>Chest Width (in)</div>
                <div>Height (cm)</div>
                <div>Weight (kg)</div>
              </div>

              {spec.groups.map((grp) => {
                const ageMatch =
                  !selectedAge || grp.category.toLowerCase() === selectedAge.trim().toLowerCase()
                return (
                  <div key={grp.category} className="sg-group">
                    <div className="sg-cat">{grp.category}</div>
                    <div className="sg-rows">
                      {grp.rows.map((r) => {
                        const isSel = selectedSize?.toUpperCase() === r.size.toUpperCase() && ageMatch
                        return (
                          <div key={r.size} className={`sg-row ${isSel ? 'is-selected' : ''}`}>
                            <div>{r.size}</div>
                            <div>{r.length}</div>
                            <div>{r.chest}</div>
                            <div>{r.height}</div>
                            <div>{r.weight}</div>
                          </div>
                        )
                      })}
                    </div>
                  </div>
                )
              })}
            </div>
            {spec.note && <p className="sg-note">{spec.note}</p>}
          </div>
        </div>

        <div className="sg-foot">
        </div>
      </div>
    </Modal>
  )
}
