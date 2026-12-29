/*
 * Craeftware core. Do not edit (CLAUDE.md).
 *
 * JSON documents as plain Java values (Map, List, String, Number, Boolean, null), the way the
 * engine handles them in JavaScript. MISSING stands for a key that isn't there, which JavaScript
 * tells apart from null.
 */
package craeftware.core;

import java.util.List;
import java.util.Map;
import java.util.stream.Collectors;
import tools.jackson.databind.json.JsonMapper;

public final class Json {
  private Json() {}

  private static final JsonMapper MAPPER = JsonMapper.builder().build();

  /** A key that isn't there (JavaScript's undefined). */
  public static final Object MISSING = new Object() {
    @Override
    public String toString() {
      return "undefined";
    }
  };

  /** The value at a key, or MISSING. */
  public static Object at(Object map, String key) {
    if (map instanceof Map<?, ?> m && m.containsKey(key)) return m.get(key);
    return MISSING;
  }

  public static boolean isNullish(Object v) {
    return v == null || v == MISSING;
  }

  /** JavaScript's truthiness. */
  public static boolean truthy(Object v) {
    if (isNullish(v)) return false;
    if (v instanceof Boolean b) return b;
    if (v instanceof String s) return !s.isEmpty();
    if (v instanceof Number n) return n.doubleValue() != 0 && !Double.isNaN(n.doubleValue());
    return true;
  }

  public static Object read(String text) {
    return MAPPER.readValue(text, Object.class);
  }

  public static String write(Object v) {
    return MAPPER.writeValueAsString(v);
  }

  /** JSON.stringify(a) === JSON.stringify(b). */
  public static boolean same(Object a, Object b) {
    if (a == MISSING || b == MISSING) return a == b;
    return write(a).equals(write(b));
  }

  /** JavaScript's String(v ?? ''). */
  public static String string(Object v) {
    if (isNullish(v)) return "";
    if (v instanceof Double d && !d.isInfinite() && d == Math.rint(d)) return Long.toString(d.longValue());
    if (v instanceof List<?> l) return l.stream().map(Json::string).collect(Collectors.joining(","));
    if (v instanceof Map<?, ?>) return "[object Object]";
    return v.toString();
  }
}
