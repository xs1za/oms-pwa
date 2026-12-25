/// <reference types="vite/client" />

interface ImportMetaEnv {
  readonly API_BASE_URL?: string;
}

interface Window {
  __PWA_CONFIG__?: {
    API_BASE_URL?: string;
  };
}

interface ImportMeta {
  readonly env: ImportMetaEnv;
}
