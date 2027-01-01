export interface RoutineStep {
  tool: string;
  args: Record<string, unknown>;
}

export interface RoutineDef {
  name: string;
  description: string;
  steps: RoutineStep[];
  builtIn: boolean;
}

export interface RoutineSaveResult {
  ok: boolean;
  error?: string;
  message: string;
  stepsCount: number;
}

const STORAGE_KEY = 'vision_routines_store_v1';
const MAX_ROUTINES = 30;
export const MAX_ROUTINE_STEPS = 10;

const BUILT_IN_ROUTINES: RoutineDef[] = [
  {
    name: 'morning briefing',
    description: 'Checks battery, weather, and saved notes.',
    steps: [
      { tool: 'battery_status', args: {} },
      { tool: 'get_weather', args: { city: 'New Delhi' } },
      { tool: 'manage_note', args: { action: 'list' } },
    ],
    builtIn: true,
  },
  {
    name: 'trading mode',
    description: 'Prepares your workspace and opens NSE market overview.',
    steps: [
      { tool: 'open_url', args: { url: 'https://www.nseindia.com' } },
    ],
    builtIn: true,
  },
  {
    name: 'sleep mode',
    description: 'Logs quiet mode check and reviews saved reminders/notes.',
    steps: [
      { tool: 'battery_status', args: {} },
      { tool: 'manage_note', args: { action: 'list' } },
    ],
    builtIn: true,
  },
];

export function validateRoutineSteps(
  stepsJson: string
): { steps: RoutineStep[]; error: string | null } {
  const cleaned = stepsJson.trim();
  if (!cleaned) {
    return {
      steps: [],
      error: `Routine steps cannot be empty. Provide a JSON array of 1 to ${MAX_ROUTINE_STEPS} steps.`,
    };
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(cleaned);
  } catch {
    return { steps: [], error: 'steps_json must be a valid JSON array.' };
  }
  if (!Array.isArray(parsed)) {
    return { steps: [], error: 'steps_json must be a valid JSON array.' };
  }
  if (parsed.length > MAX_ROUTINE_STEPS) {
    return {
      steps: [],
      error: `Routine has ${parsed.length} steps; maximum allowed is ${MAX_ROUTINE_STEPS} steps.`,
    };
  }
  const steps: RoutineStep[] = [];
  for (let i = 0; i < parsed.length; i++) {
    const obj = parsed[i] as Record<string, unknown> | null;
    if (!obj || typeof obj !== 'object' || Array.isArray(obj)) {
      return {
        steps: [],
        error: `Step ${i + 1} must be a JSON object with 'tool' and optional 'args'.`,
      };
    }
    const tool = String(obj.tool ?? '').trim();
    if (!tool) {
      return { steps: [], error: `Step ${i + 1} is missing a valid 'tool' name.` };
    }
    if (tool === 'run_routine' || tool === 'manage_routine') {
      return { steps: [], error: `Step ${i + 1} cannot invoke '${tool}' inside a routine.` };
    }
    if (obj.args !== undefined && obj.args !== null && (typeof obj.args !== 'object' || Array.isArray(obj.args))) {
      return { steps: [], error: `Step ${i + 1} 'args' must be a JSON object.` };
    }
    steps.push({
      tool,
      args: (obj.args as Record<string, unknown>) || {},
    });
  }
  if (steps.length === 0) {
    return { steps: [], error: 'Routine must include at least 1 valid step.' };
  }
  return { steps, error: null };
}

function loadCustomRoutines(): RoutineDef[] {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return [];
    const arr = JSON.parse(raw) as Array<{
      name?: string;
      description?: string;
      steps?: RoutineStep[];
    }>;
    if (!Array.isArray(arr)) return [];
    return arr
      .filter((r) => r?.name?.trim() && Array.isArray(r.steps) && r.steps.length > 0)
      .map((r) => ({
        name: String(r.name).trim(),
        description: String(r.description ?? '').trim(),
        steps: r.steps!,
        builtIn: false,
      }));
  } catch {
    return [];
  }
}

function persistCustom(list: RoutineDef[]): void {
  try {
    const out = list.slice(0, MAX_ROUTINES).map((r) => ({
      name: r.name,
      description: r.description,
      steps: r.steps,
    }));
    localStorage.setItem(STORAGE_KEY, JSON.stringify(out));
  } catch {
    // Ignore
  }
}

export function listAllRoutines(): RoutineDef[] {
  const custom = loadCustomRoutines();
  const customNames = new Set(custom.map((r) => r.name.toLowerCase()));
  const builtIns = BUILT_IN_ROUTINES.filter((r) => !customNames.has(r.name.toLowerCase()));
  return [...custom, ...builtIns];
}

export function findRoutine(query: string): RoutineDef | undefined {
  const q = query.trim().toLowerCase();
  if (!q) return undefined;
  const all = listAllRoutines();
  return (
    all.find((r) => r.name.toLowerCase() === q) ||
    all.find((r) => q.includes(r.name.toLowerCase()) || r.name.toLowerCase().includes(q))
  );
}

export function saveRoutineDetailed(
  name: string,
  description: string,
  stepsJson: string
): RoutineSaveResult {
  const cleanName = name.trim().toLowerCase();
  if (!cleanName) {
    return {
      ok: false,
      error: 'invalid_routine_name',
      message: 'Routine name cannot be empty.',
      stepsCount: 0,
    };
  }
  const { steps, error } = validateRoutineSteps(stepsJson);
  if (error) {
    return {
      ok: false,
      error: 'invalid_routine_steps',
      message: error,
      stepsCount: 0,
    };
  }
  const next: RoutineDef[] = [
    {
      name: cleanName,
      description: description.trim() || `Custom routine (${cleanName})`,
      steps,
      builtIn: false,
    },
    ...loadCustomRoutines().filter((r) => r.name.toLowerCase() !== cleanName),
  ];
  persistCustom(next);
  return {
    ok: true,
    message: `Saved routine '${cleanName}' with ${steps.length} step(s).`,
    stepsCount: steps.length,
  };
}

export function deleteRoutine(name: string): boolean {
  const clean = name.trim().toLowerCase();
  if (!clean) return false;
  const existing = loadCustomRoutines();
  const next = existing.filter((r) => r.name.toLowerCase() !== clean);
  if (next.length === existing.length) return false;
  persistCustom(next);
  return true;
}
