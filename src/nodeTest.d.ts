// The Node APIs tests use: the chat guard tests run its hook (see claude.test.ts), the ambient
// sound tests list public/sounds, and the database tests run the app's migrations in SQLite. The
// app runs in a webview and has no Node types; adding @types/node would change globals like
// setTimeout for it.
declare module "node:child_process" {
  export function spawnSync(
    command: string,
    args: string[],
    options: { input: string; encoding: "utf8" },
  ): { status: number | null; stdout: string; stderr: string };
}

declare module "node:fs" {
  export function existsSync(path: string): boolean;
  export function readdirSync(path: string | URL): string[];
  export function readFileSync(path: string | URL, encoding: "utf8"): string;
}

declare module "node:sqlite" {
  export class DatabaseSync {
    constructor(path: string);
    exec(sql: string): void;
    prepare(sql: string): { all(params: Record<string, unknown>): unknown[]; run(params: Record<string, unknown>): unknown };
  }
}
