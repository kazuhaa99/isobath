import { execFileSync } from 'node:child_process';
import path from 'node:path';

/** Собирает образ тестового сервера. Если ничего не менялось, это доли секунды. */
export default function setup(): void {
  execFileSync('docker', ['build', '-q', '-t', 'isobath-test-ssh', path.join(import.meta.dirname, '..', 'server')], { stdio: ['ignore', 'ignore', 'inherit'] });
}
