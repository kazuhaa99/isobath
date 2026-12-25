import { z } from 'zod';
import { serverDraft } from '../../shared/schema';
import type { DiskParts, ServerDraft, ServerStats } from '../../shared/servers';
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
});
const stored = z.object({ id: z.uuid(), draft: serverDraft });

export interface StoredServer {
  id: string;
  draft: ServerDraft;
}

export interface LastSeen {
  stats: ServerStats | null;
  parts: DiskParts | null;
}

/** Список серверов и последние показатели, чтобы было что показать без связи. */
export class ServerStore {
  servers: StoredServer[] = [];
  private seen: Record<string, LastSeen> = {};
  private readonly listFile: JsonFile<StoredServer[]>;
  private readonly seenFile: JsonFile<Record<string, LastSeen>>;

  constructor(listPath: string, seenPath: string) {
    this.listFile = new JsonFile(listPath, z.array(stored), []);
    this.seenFile = new JsonFile(seenPath, z.record(z.string(), lastSeen) as z.ZodType<Record<string, LastSeen>>, {});
  }

  async load(): Promise<void> {
    this.servers = await this.listFile.read();
    this.seen = await this.seenFile.read();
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
    await Promise.all([this.listFile.write(this.servers), this.seenFile.write(this.seen)]);
  }

  lastSeen(id: string): LastSeen {
    return this.seen[id] ?? { stats: null, parts: null };
  }

  async remember(id: string, seen: LastSeen): Promise<void> {
    this.seen[id] = seen;
    await this.seenFile.write(this.seen);
  }
}
