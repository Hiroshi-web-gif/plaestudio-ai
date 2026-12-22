/// <reference types="vite/client" />

declare module 'pdfjs-dist/build/pdf.worker.min.mjs?worker&inline' {
  const WorkerConstructor: new () => Worker;
  export default WorkerConstructor;
}
