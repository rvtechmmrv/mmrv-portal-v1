// The same allowlist supplies guest choices and the Worker’s queue mapping.
// IDs travel over the wire. Names and amounts never come from the browser.
export const maintenance = [
  {
    label: 'A/C Deep Clean & Tune-Up',
    description: 'Cools better, runs quieter, and catches worn capacitors before July hits.',
    options: [
      { id: 'ac-first', label: 'First A/C unit', name: 'AC Clean - 1st', price: 175, member: 140 },
      { id: 'ac-extra', label: 'Additional A/C unit', name: 'AC Clean - add. units', price: 75, member: 25 },
    ],
  },
  {
    label: 'Water Heater Flush & Anode Check',
    description: 'Clears scale buildup and checks the rod before it rusts out the tank.',
    options: [
      { id: 'water-flush', label: 'Water Heater Flush', name: 'Water Heater Flush', price: 175, scope: true },
      {
        id: 'water-inspect',
        label: 'Water Heater Drain & Inspect',
        name: 'Water Heater Flush',
        price: 125,
        member: 100,
        scope: true,
      },
      { id: 'water-decalc', label: 'Water Heater De-calcify', name: 'Water Heater De-calcify', price: 225 },
    ],
  },
  {
    label: 'Roof & Lap Seal Check / Reseal',
    description: 'Stops small roof cracks before they turn into water damage.',
    options: [{ id: 'roof', name: 'Lap Sealant Service', price: 25, unit: '/lin ft' }],
  },
  {
    label: 'Black & Gray Tank Hydro-Jetting',
    description: 'Clears stubborn clogs and gets stuck tank sensors reading again.',
    options: [{ id: 'jetting', name: 'Tank Jetting', price: 175 }],
  },
  {
    label: 'Full RV Winterization',
    description: 'Protects lines, valves, and water heater before East Texas freezes.',
    options: [{ id: 'winter', name: 'Winterization', price: 275, member: 250 }],
  },
  {
    label: 'Spring Ready Checkup',
    description: 'Gets water, A/C, furnace, and roof seals ready for trip season.',
    options: [{ id: 'spring', name: 'Spring Bloom', price: 325, member: 300 }],
  },
  {
    label: 'Pre-Trip / Pre-Sale Full Rig Refresh',
    description: 'A/Cs, furnace, water heater, 12V/120V check, roof seals, plus roof & awning detail.',
    options: [{ id: 'refresh', name: 'Market-Ready Package', price: 675 }],
  },
]
export const installs = [
  { id: 'ac-replace', label: 'A/C Unit Replacement', name: 'AC Replacement', price: 375 },
  {
    id: 'awning-replace',
    label: 'Awning Fabric Replacement',
    name: 'Awning Replacement (Fabric Only)',
    price: 175,
  },
  { id: 'solar-install', label: 'Solar & Lithium Install', name: 'Solar/Lithium Install' },
  { id: 'general-install', label: 'Accessory / Component Install', name: 'General Install' },
]

const repair = { id: 'repair', label: 'General repair', name: 'General Repair' }
const categories = [
  'Air conditioner',
  'Refrigerator',
  'Water heater',
  'Furnace',
  'Power converter',
  'Power awning',
  'Stabilizer jacks',
]
export const topics = [
  ...categories.map((label) => ({
    id: 'fault-' + label.toLowerCase().replaceAll(' ', '-'),
    label,
    name: repair.name,
    scope: true,
    fallback: true,
  })),
  { id: 'solar-repair', label: 'Solar / Lithium', name: repair.name, scope: true },
  { id: 'other', label: 'Something else', name: repair.name, scope: true },
]
export const labor = (membership) => (membership?.var ? 127.5 : membership?.enabled ? 135 : 150)
const choices = maintenance.flatMap((group) => group.options.map((o) => ({ ...o, label: o.label || group.label })))
// A QuoteIQ record alone cannot establish which narrower scope a guest requested.
export const catalog = [...choices.filter((o) => o.id !== 'water-inspect'), ...installs, repair]
export const serviceOptions = [...choices, ...installs, ...topics]
const byId = new Map(serviceOptions.map((o) => [o.id, o]))

export function selection(ids, equipment) {
  const services = new Set()
  const scopes = []
  for (const id of new Set(ids)) {
    const option = byId.get(id)
    if (!option) return null
    services.add(option.name)
    if (option.scope) scopes.push(option.label)
  }
  if (equipment.length) services.add(repair.name)
  return services.size ? { services: [...services], scopes } : null
}
