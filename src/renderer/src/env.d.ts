import type { IsobathApi } from '../../shared/ipc';

declare global {
  interface Window {
    readonly isobath: IsobathApi;
  }
}
