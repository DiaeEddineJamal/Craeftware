// Vite's `?worker` imports (workspace/monaco.ts)
declare module '*?worker' {
  const Worker: { new (): Worker };
  export default Worker;
}
