export interface BatteryHintGuide {
  manufacturer: string;
  title: string;
  steps: string[];
}

const XIAOMI_GUIDE: BatteryHintGuide = {
  manufacturer: 'Xiaomi / Redmi / POCO',
  title: 'Allow background activity on MIUI / HyperOS',
  steps: [
    'Open Settings > Apps > Manage apps > Presence.',
    'Enable Autostart.',
    'Under Battery saver, choose "No restrictions".',
  ],
};

const SAMSUNG_GUIDE: BatteryHintGuide = {
  manufacturer: 'Samsung',
  title: 'Exclude Presence from sleeping apps',
  steps: [
    'Open Settings > Apps > Presence > Battery.',
    'Select "Unrestricted".',
    'In Device care > Battery > Background usage limits, ensure Presence is not in Sleeping or Deep sleeping apps.',
  ],
};

const OPPO_GUIDE: BatteryHintGuide = {
  manufacturer: 'Oppo / OnePlus / Realme',
  title: 'Allow background running on ColorOS / OxygenOS / Realme UI',
  steps: [
    'Open Settings > Apps > Presence > Battery usage.',
    'Enable "Allow background activity" and "Allow auto-launch".',
  ],
};

const VIVO_GUIDE: BatteryHintGuide = {
  manufacturer: 'Vivo / iQOO',
  title: 'Allow high background power usage on FuntouchOS',
  steps: [
    'Open Settings > Battery > Background power consumption management.',
    'Find Presence and select "Allow high background power usage".',
  ],
};

export function selectBatteryHintGuide(manufacturerInput?: string | null): BatteryHintGuide {
  const m = (manufacturerInput ?? '').toLowerCase();
  if (m.includes('xiaomi') || m.includes('redmi') || m.includes('poco')) {
    return XIAOMI_GUIDE;
  }
  if (m.includes('samsung')) {
    return SAMSUNG_GUIDE;
  }
  if (m.includes('oppo') || m.includes('oneplus') || m.includes('realme')) {
    return OPPO_GUIDE;
  }
  if (m.includes('vivo') || m.includes('iqoo')) {
    return VIVO_GUIDE;
  }
  return {
    manufacturer: manufacturerInput || 'Android',
    title: 'Keep background attendance tracking reliable',
    steps: [
      'Open Settings > Apps > Presence > Battery.',
      'Choose "Unrestricted" so the system does not pause scanning during sessions.',
    ],
  };
}
