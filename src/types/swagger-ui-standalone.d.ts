/** Self-contained Swagger UI bundle, aliased in web/vite.config.ts. */
declare module 'swagger-ui-standalone' {
  const SwaggerUI: (options: { domNode: HTMLElement; url: string } & Record<string, unknown>) => unknown;
  export default SwaggerUI;
}
