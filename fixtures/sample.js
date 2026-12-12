// Fictional local fixtures. No live guest tokens or payment destinations.
export const garages = [
  {
    id: 'rig-imagine',
    customer: 'Casey Morgan',
    year: 2022,
    make: 'Grand Design',
    model: 'Imagine 2670MK',
    type: 'Travel Trailer',
    vin: '573TE322XNDEM1842',
    roof: 'TPO membrane',
    battery: '200 Ah LiFePO4, 12 V',
    solar: '400 W rooftop, 30 A MPPT',
    membership: { enabled: true, var: false },
    equipment: [
      {
        id: 'ac-front', category: 'ac', name: 'Air conditioner', brand: 'Dometic',
        model: 'B59516.711C0', serial: 'DM-2511-0732',
        installed: '2025-05-14', warranty: '2027-05-14', photoId: 'plate-ac',
      },
      {
        id: 'fridge-main', category: 'fridge', name: 'Refrigerator', brand: 'Furrion',
        model: 'FCR10DCDTA', serial: 'FR-25A-64051',
        installed: '2025-01-20', warranty: '2027-01-20', photoId: 'plate-fridge',
      },
      {
        id: 'water-main', category: 'water', name: 'Water heater', brand: 'Suburban',
        model: 'SW6DE', serial: 'SU-2217-4560',
        installed: '2022-04-07', warranty: '2024-04-07', photoId: 'plate-water',
      },
      {
        id: 'furnace-main', category: 'furnace', name: 'Furnace', brand: 'Dometic',
        model: 'DFMD30121', serial: 'DM-2548-6951',
        installed: '2025-11-21', warranty: '2027-11-21', photoId: 'plate-furnace',
      },
      {
        id: 'converter-main', category: 'power', name: 'Power converter', brand: 'Progressive Dynamics',
        model: 'PD4655LIV', serial: 'PD-2608-2093',
        installed: '2026-08-12', warranty: '2028-08-12', photoId: 'plate-converter',
      },
      {
        id: 'awning-main', category: 'awning', name: 'Power awning', brand: 'Solera',
        model: '18V Classic', serial: 'SL-2204-8501',
        installed: '2022-04-07', warranty: '2025-04-07', photoId: 'plate-awning',
      },
      {
        id: 'jacks', category: 'leveling', name: 'Stabilizer jacks', brand: 'Lippert',
        model: 'PSX1', serial: 'LP-2502-4568',
        installed: '2025-02-06', warranty: '2027-02-06', photoId: 'plate-jacks',
      },
      {
        id: 'controller', category: 'solar', name: 'Solar controller', brand: 'Victron Energy',
        model: 'SmartSolar 100/30', serial: 'VE-2607-2221',
        installed: '2026-08-12', warranty: '2031-08-12', photoId: 'plate-controller',
      },
    ],
    history: [
      {
        id: 'roof-check', title: 'Roof and AC inspection', date: '2026-10-16',
        summary: 'Resealed the front vent, cleared the AC drain and washed the return air filter.',
      },
      {
        id: 'solar-install', title: '400 W solar installation', date: '2026-08-12',
        summary: 'Added two rooftop panels, a solar controller and a 200 Ah lithium battery. Verified charging in the sun.',
      },
      {
        id: 'furnace-repair', title: 'Furnace replacement', date: '2025-11-21',
        summary: 'Replaced the furnace and checked airflow at each vent.',
      },
      {
        id: 'ac-install', title: 'Rooftop AC replacement', date: '2025-05-14',
        summary: 'Installed a new rooftop AC and checked the roof seal.',
      },
    ],
    documents: [
      { id: 'doc-inspection', title: 'Roof and AC inspection', date: '2026-10-16', kind: 'Inspection report' },
      { id: 'doc-solar', title: '400 W solar system', date: '2026-08-12', kind: 'Solar diagram' },
    ],
    jobs: [
      {
        id: 'job-awning', title: 'Awning motor replacement', stage: 'Parts Ordered',
        updated: '2026-12-10T20:32:00Z', dates: ['2026-12-08', '2026-12-10'],
        detail: 'Your new awning motor is on order. Once it arrives, June can help you pick a time for the repair.',
      },
    ],
    billing: [
      {
        id: 'INV-1047', kind: 'Invoice', amountCents: 18500, date: '2026-12-08',
        title: 'Awning motor deposit', url: 'https://example.invalid/invoice/INV-1047',
      },
    ],
    privateNotes: 'IMAGINE-PRIVATE: Return the spare motor to the vendor.',
    internalCostCents: 13721,
  },
  {
    id: 'rig-minnie',
    customer: 'Jordan Blake',
    year: 2019,
    make: 'Winnebago',
    model: 'Minnie Winnie 26A',
    type: 'Class C Motorhome',
    vin: '1FDXE4FS4KDSA8024',
    roof: 'Fiberglass',
    battery: 'Two 100 Ah AGM batteries, 12 V',
    solar: 'Portable 100 W panel',
    membership: { enabled: false, var: false },
    equipment: [
      {
        id: 'ac-rear', category: 'ac', name: 'Rear air conditioner', brand: 'Coleman-Mach',
        model: '48204C866', serial: 'CM-2412-9410',
        installed: '2024-12-22', warranty: '2026-12-22', photoId: 'plate-rear',
      },
      {
        id: 'inverter', category: 'power', name: 'Inverter', brand: 'Xantrex',
        model: 'Freedom X 1000', serial: 'XT-2405-5298',
        installed: '2024-05-09', warranty: '2026-05-09', photoId: 'plate-inverter',
      },
    ],
    history: [
      {
        id: 'rear-repair', title: 'Rear AC replacement', date: '2024-12-22',
        summary: 'Replaced the rear AC and verified cooling at all three fan speeds.',
      },
    ],
    documents: [],
    jobs: [
      {
        id: 'job-inverter', title: 'Inverter replacement', stage: 'Booked',
        updated: '2026-12-11T15:10:00Z', dates: ['2026-12-11'],
        detail: 'The estimate is ready for your review before we order the inverter.',
      },
    ],
    billing: [
      {
        id: 'EST-1092', kind: 'Estimate', amountCents: 62900, date: '2026-12-11',
        title: 'Inverter replacement', url: 'https://example.invalid/estimate/EST-1092',
      },
    ],
    privateNotes: 'MINNIE-PRIVATE: Verify supplier credit with the parts desk.',
    internalCostCents: 31849,
  },
]

export const media = {
  'doc-inspection': 'inspection.pdf',
  'doc-solar': 'solar.pdf',
  ...Object.fromEntries(garages.flatMap(rig =>
    rig.equipment.map(({ photoId }) => [photoId, photoId + '.jpg'])
  )),
}
