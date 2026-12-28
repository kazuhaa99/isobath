import { z } from 'zod';
import type { DiskScan } from '../../shared/disk';
import { serverDraft } from '../../shared/schema';
import type { DiskParts, Gpu, ServerDraft, ServerStats } from '../../shared/servers';
import { JsonFile } from './json-file';

const bytes = z.number().nonnegative();
const lastSeen = z.object({
  stats: z.object({
    at: z.number(),
    cpu: z.number().nullable(),
    memory: z.object({ used: bytes, total: bytes }).nullable(),
    disk: z.object({ used: bytes, total: bytes, free: bytes }).nullable(),
  }).nullable(),
  parts: z.object({ at: z.number(), parts: z.partialRecord(z.enum(['system', 'docker', 'data', 'logs', 'home']), bytes) }).nullable(),
  /* В файлах прежних версий этого поля нет. */
  gpus: z.array(z.object({ name: z.string(), load: z.number().nullable(), memory: z.object({ used: bytes, total: bytes }).nullable(), heat: z.number().nullable() })).default([]),
});
const scan = z.object({
  id: z.uuid(),
  disk: z.object({ mount: z.string(), total: bytes, used: bytes, free: bytes }),
  state: z.enum(['done', 'stopped', 'lost', 'failed']),
  at: z.number(),
  entries: z.array(z.tuple([z.string(), bytes])),
  denied: z.array(z.string()),
  deniedTotal: z.number(),
});
/** В файле хватит самых больших папок: остальные на карте не разглядеть. */
const KEEP = 3000;
const stored = z.object({ id: z.uuid(), draft: serverDraft });

export interface StoredServer {
  id: string;
  draft: ServerDraft;
}

export interface LastSeen {
  stats: ServerStats | null;
  parts: DiskParts | null;
  gpus: Gpu[];
}

/** Список серверов и последние показатели, чтобы было что показать без связи. */
export class ServerStore {
  servers: StoredServer[] = [];
  private seen: Record<string, LastSeen> = {};
  private readonly listFile: JsonFile<StoredServer[]>;
  private readonly seenFile: JsonFile<Record<string, LastSeen>>;

  private scans: Record<string, DiskScan> = {};
  private readonly scanFile: JsonFile<Record<string, DiskScan>>;

  constructor(listPath: string, seenPath: string, scanPath: string) {
    this.scanFile = new JsonFile(scanPath, z.record(z.string(), scan) as z.ZodType<Record<string, DiskScan>>, {});
    this.listFile = new JsonFile(listPath, z.array(stored), []);
    this.seenFile = new JsonFile(seenPath, z.record(z.string(), lastSeen) as z.ZodType<Record<string, LastSeen>>, {});
  }

  async load(): Promise<void> {
    this.servers = await this.listFile.read();
    this.seen = await this.seenFile.read();
    this.scans = await this.scanFile.read();
  }

  async save(server: StoredServer): Promise<void> {
    const index = this.servers.findIndex(({ id }) => id === server.id);
    if (index < 0) this.servers.push(server);
    else this.servers[index] = server;
    await this.listFile.write(this.servers);
  }

  async remove(id: string): Promise<void> {
    this.servers = this.servers.filter((server) => server.id !== id);
    delete this.seen[id];
    delete this.scans[id];
    await Promise.all([this.listFile.write(this.servers), this.seenFile.write(this.seen), this.scanFile.write(this.scans)]);
  }

  lastSeen(id: string): LastSeen {
    return this.seen[id] ?? { stats: null, parts: null, gpus: [] };
  }

  lastScan(id: string): DiskScan | null {
    return this.scans[id] ?? null;
  }

  async rememberScan(id: string, done: DiskScan): Promise<void> {
    const entries = done.entries.length > KEEP ? [...done.entries].sort((a, b) => b[1] - a[1]).slice(0, KEEP) : done.entries;
    this.scans[id] = { ...done, entries };
    await this.scanFile.write(this.scans);
  }

  async remember(id: string, seen: LastSeen): Promise<void> {
    this.seen[id] = seen;
    await this.seenFile.write(this.seen);
  }
}
