import { Behavior, Type, type FunctionDeclaration } from '@google/genai';

export const VISION_VOICE_NAMES = new Set([
  'Aoede',
  'Charon',
  'Kore',
  'Fenrir',
  'Puck',
  'Leda',
  'Orus',
  'Zephyr',
]);

export interface VisionToolDef {
  name: string;
  description: string;
  parameters: {
    type: 'object';
    properties: Record<string, { type: string; description: string }>;
    required?: string[];
  };
}

export const VISION_TOOL_DEFS: VisionToolDef[] = [
  {
    name: 'remember_fact',
    description:
      'Save a lasting user preference, instruction, ongoing project, or fact into Vision persistent memory. Never save passwords, PINs, OTPs, CVVs, or API keys.',
    parameters: {
      type: 'object',
      properties: {
        key: { type: 'string', description: 'Short identifier key (e.g. favourite_site, reply_style).' },
        value: { type: 'string', description: 'Fact or rule value to remember.' },
        category: { type: 'string', description: 'Optional: preference, instruction, project, fact, or routine.' },
      },
      required: ['key', 'value'],
    },
  },
  {
    name: 'list_memories',
    description: 'List all saved memories in Vision persistent memory.',
    parameters: { type: 'object', properties: {} },
  },
  {
    name: 'delete_memory',
    description: 'Delete a saved memory by key name or 1-based index.',
    parameters: {
      type: 'object',
      properties: {
        key_or_index: { type: 'string', description: 'Memory key name or 1-based index.' },
      },
      required: ['key_or_index'],
    },
  },
  {
    name: 'manage_note',
    description: 'Create/save, list, or delete persistent Vision notes.',
    parameters: {
      type: 'object',
      properties: {
        action: { type: 'string', description: 'save, list, or delete.' },
        title: { type: 'string', description: 'Note title (for save/delete).' },
        content: { type: 'string', description: 'Note body (for save).' },
      },
      required: ['action'],
    },
  },
  {
    name: 'manage_routine',
    description: 'Create, list, or delete multi-step routines (1-10 steps).',
    parameters: {
      type: 'object',
      properties: {
        action: { type: 'string', description: 'save, list, or delete.' },
        name: { type: 'string', description: 'Routine name.' },
        description: { type: 'string', description: 'Short description of the routine.' },
        steps_json: {
          type: 'string',
          description: 'JSON array of 1-10 steps: [{"tool":"...","args":{...}}].',
        },
      },
      required: ['action'],
    },
  },
  {
    name: 'run_routine',
    description: 'Execute a saved or built-in routine (morning briefing, trading mode, sleep mode).',
    parameters: {
      type: 'object',
      properties: {
        name: { type: 'string', description: 'Routine name to run.' },
      },
      required: ['name'],
    },
  },
  {
    name: 'save_project_file',
    description: 'Save a file into the local Vision code/web workspace.',
    parameters: {
      type: 'object',
      properties: {
        project: { type: 'string', description: 'Project slug name.' },
        file_path: { type: 'string', description: 'Relative path (e.g. index.html, src/app.js).' },
        content: { type: 'string', description: 'Complete file content.' },
      },
      required: ['project', 'file_path', 'content'],
    },
  },
  {
    name: 'read_project_file',
    description: 'Read a file from the local Vision code/web workspace.',
    parameters: {
      type: 'object',
      properties: {
        project: { type: 'string', description: 'Project slug name.' },
        file_path: { type: 'string', description: 'Relative file path.' },
      },
      required: ['project', 'file_path'],
    },
  },
  {
    name: 'list_projects',
    description: 'List all workspace projects or files inside a specific project.',
    parameters: {
      type: 'object',
      properties: {
        project: { type: 'string', description: 'Optional project name to list its files.' },
      },
    },
  },
  {
    name: 'preview_web_project',
    description: 'Open an interactive live preview for a web project saved in the workspace.',
    parameters: {
      type: 'object',
      properties: {
        project: { type: 'string', description: 'Project slug name.' },
        entry_file: { type: 'string', description: 'Entry HTML file, defaults to index.html.' },
      },
      required: ['project'],
    },
  },
  {
    name: 'export_project_zip',
    description: 'Export a workspace project as a downloadable ZIP archive.',
    parameters: {
      type: 'object',
      properties: {
        project: { type: 'string', description: 'Project slug name.' },
      },
      required: ['project'],
    },
  },
  {
    name: 'deep_think_plan',
    description: 'Generate a structured multi-step engineering or strategy plan before building complex projects.',
    parameters: {
      type: 'object',
      properties: {
        task: { type: 'string', description: 'Task or problem to plan.' },
        context: { type: 'string', description: 'Optional extra context.' },
        mode: { type: 'string', description: 'pro or fast.' },
      },
      required: ['task'],
    },
  },
  {
    name: 'get_weather',
    description: 'Fetch current weather for a city.',
    parameters: {
      type: 'object',
      properties: {
        city: { type: 'string', description: 'City name (e.g. New Delhi, Mumbai, London).' },
      },
      required: ['city'],
    },
  },
  {
    name: 'battery_status',
    description: 'Check device battery level and charging status.',
    parameters: { type: 'object', properties: {} },
  },
  {
    name: 'set_timer',
    description: 'Start a countdown timer in seconds.',
    parameters: {
      type: 'object',
      properties: {
        seconds: { type: 'integer', description: 'Duration in seconds.' },
        label: { type: 'string', description: 'Optional timer label.' },
      },
      required: ['seconds'],
    },
  },
  {
    name: 'set_alarm',
    description: 'Set a local alarm for an hour and minute.',
    parameters: {
      type: 'object',
      properties: {
        hour: { type: 'integer', description: 'Hour in 24h format (0-23).' },
        minute: { type: 'integer', description: 'Minute (0-59).' },
        label: { type: 'string', description: 'Optional alarm label.' },
      },
      required: ['hour', 'minute'],
    },
  },
  {
    name: 'open_url',
    description: 'Provide a safe web URL for the user to open (blocks banking/payment/wallet sites).',
    parameters: {
      type: 'object',
      properties: {
        url: { type: 'string', description: 'Full https:// URL.' },
      },
      required: ['url'],
    },
  },
  {
    name: 'github_create_repo',
    description: 'Create a GitHub repository. Requires explicit user confirmation in the UI.',
    parameters: {
      type: 'object',
      properties: {
        name: { type: 'string', description: 'Repository slug.' },
        description: { type: 'string', description: 'Optional description.' },
        is_private: { type: 'boolean', description: 'Whether the repository is private.' },
        enable_pages: { type: 'boolean', description: 'Enable GitHub Pages.' },
      },
      required: ['name'],
    },
  },
  {
    name: 'github_push_file',
    description: 'Push a single file to a GitHub repo. Requires explicit user confirmation in the UI.',
    parameters: {
      type: 'object',
      properties: {
        repo: { type: 'string', description: 'owner/repo or repo name.' },
        file_path: { type: 'string', description: 'Target file path in repo.' },
        content: { type: 'string', description: 'File content.' },
        commit_message: { type: 'string', description: 'Commit message.' },
      },
      required: ['repo', 'file_path', 'content'],
    },
  },
  {
    name: 'github_push_project',
    description: 'Push all files from a local workspace project to GitHub. Requires explicit user confirmation in the UI.',
    parameters: {
      type: 'object',
      properties: {
        project: { type: 'string', description: 'Local workspace project name.' },
        repo: { type: 'string', description: 'Target GitHub repo.' },
        enable_pages: { type: 'boolean', description: 'Enable GitHub Pages.' },
      },
      required: ['project', 'repo'],
    },
  },
  {
    name: 'github_check_status',
    description: 'Check recent GitHub Actions runs and GitHub Pages status for a repo.',
    parameters: {
      type: 'object',
      properties: {
        repo: { type: 'string', description: 'owner/repo or repo name.' },
      },
      required: ['repo'],
    },
  },
  {
    name: 'mcp_list_tools',
    description: 'List available tools from the configured MCP server.',
    parameters: {
      type: 'object',
      properties: {
        server_url: { type: 'string', description: 'Optional override MCP URL.' },
      },
    },
  },
  {
    name: 'mcp_call_tool',
    description: 'Invoke a tool on the configured MCP server.',
    parameters: {
      type: 'object',
      properties: {
        tool_name: { type: 'string', description: 'Tool name to invoke.' },
        arguments_json: { type: 'string', description: 'JSON object string of arguments.' },
        server_url: { type: 'string', description: 'Optional override MCP URL.' },
      },
      required: ['tool_name'],
    },
  },
  {
    name: 'sync_cloud_rules',
    description: 'Fetch and cache user workflow preferences from the configured Cloud Rules URL.',
    parameters: {
      type: 'object',
      properties: {
        url: { type: 'string', description: 'Optional raw URL to sync from.' },
      },
    },
  },
  {
    name: 'task_done',
    description: 'Mark a multi-step task complete once proven by tool results.',
    parameters: {
      type: 'object',
      properties: {
        summary: { type: 'string', description: 'One concise summary sentence.' },
      },
      required: ['summary'],
    },
  },
];

export function toLiveFunctionDeclarations(nonBlockingAsync: boolean): FunctionDeclaration[] {
  const mapType = (t: string): Type => {
    switch (t) {
      case 'integer':
        return Type.INTEGER;
      case 'number':
        return Type.NUMBER;
      case 'boolean':
        return Type.BOOLEAN;
      case 'array':
        return Type.ARRAY;
      case 'object':
        return Type.OBJECT;
      default:
        return Type.STRING;
    }
  };

  return VISION_TOOL_DEFS.map((def) => {
    const props: Record<string, { type: Type; description: string }> = {};
    for (const [k, v] of Object.entries(def.parameters.properties)) {
      props[k] = { type: mapType(v.type), description: v.description };
    }
    const decl: FunctionDeclaration = {
      name: def.name,
      description: def.description,
      parameters: {
        type: Type.OBJECT,
        properties: props,
        ...(def.parameters.required ? { required: def.parameters.required } : {}),
      },
    };
    if (nonBlockingAsync) {
      decl.behavior = Behavior.NON_BLOCKING;
    }
    return decl;
  });
}
