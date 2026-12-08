/**
 * The protocol the browser speaks to its proxy. `"http"` (CONNECT) is the
 * default. A SOCKS5 proxy always resolves host names itself, so `"socks5"`
 * covers what is elsewhere called `socks5h`.
 */
export type ProxyScheme = "http" | "socks5";

/** Optional parts of a proxy beyond host, port and credentials. */
export interface ProxyOptions {
  /** The proxy's protocol; `"http"` when omitted. */
  scheme?: ProxyScheme;
  /**
   * A MASQUE proxy (`"host:port"`) that carries HTTP/3 with the proxy's
   * credentials, as {@link Proxy.masque} is for a rental.
   */
  masque?: string;
}
