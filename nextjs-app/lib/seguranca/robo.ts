// Robôs que se identificam no User-Agent: buscadores, prévias de link, IAs, monitores e
// programas de linha de comando. Quem se disfarça de navegador comum passa.
// "Cubot" é marca de celular; os navegadores internos do Instagram, Facebook e Pinterest são gente.
const ROBO = new RegExp([
  '(?<!cu)bot(?![a-z])', 'crawl', 'spider', 'slurp', 'scrap', 'headless', 'lighthouse', 'pagespeed', 'preview',
  'google-inspectiontool', 'googleother', 'mediapartners-google', 'google-extended', 'google favicon', 'feedfetcher',
  'facebookexternalhit', 'facebookcatalog', 'meta-external', '^whatsapp/', 'chatgpt-user', 'claude-user', 'perplexity-user',
  'ia_archiver', 'uptime', 'pingdom', 'monitor', 'phantomjs', 'puppeteer', 'playwright',
  '^curl/', '^wget/', 'python', '^axios/', '^node', 'undici', 'go-http-client', '^java/', 'libwww', 'httpclient', '^ruby', '^php',
].join('|'), 'i')

/** Sem User-Agent também conta como robô: todo navegador manda um. */
export function ehRobo(userAgent: string | null | undefined): boolean {
  const ua = userAgent?.trim()
  return !ua || ROBO.test(ua)
}
