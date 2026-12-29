/*
 * Craeftware core. Do not edit (CLAUDE.md).
 */
package craeftware.core;

import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import tools.jackson.databind.json.JsonMapper;

/**
 * What the Java side reads of a module spec (custom/modules/<name>.module.json): its name, label,
 * title field and fields. Each generated module carries its spec, so it needs no file at run time.
 */
public record ModuleDef(String name, Object label, String titleField, List<Field> fields) {
  /** A field: its type and name, whether it is per language, its label and its own fields (group, list). */
  public record Field(String type, String name, Boolean localized, Object label, List<Field> fields) {}

  private static final JsonMapper JSON = JsonMapper.builder().build();

  @SuppressWarnings("unchecked")
  public static ModuleDef parse(String spec) {
    Map<String, Object> s = JSON.readValue(spec, Map.class);
    Map<String, Object> screen = (Map<String, Object>) s.getOrDefault("screen", Map.of());
    Object title = screen.get("titleField");
    return new ModuleDef(
        (String) s.get("name"),
        s.get("label"),
        title instanceof String t ? t : "title",
        fields((List<Object>) s.getOrDefault("fields", List.of())));
  }

  @SuppressWarnings("unchecked")
  private static List<Field> fields(List<Object> raw) {
    List<Field> out = new ArrayList<>();
    for (Object o : raw) {
      Map<String, Object> f = (Map<String, Object>) o;
      Object localized = f.get("localized");
      out.add(new Field(
          (String) f.get("type"),
          (String) f.get("name"),
          localized instanceof Boolean b ? b : null,
          f.get("label"),
          fields((List<Object>) f.getOrDefault("fields", List.of()))));
    }
    return List.copyOf(out);
  }

  /** Each top-level field's label in one language (for the activity log). */
  public Map<String, String> fieldLabels(String locale) {
    Map<String, String> out = new LinkedHashMap<>();
    for (Field f : fields) out.put(f.name(), Text.label(f.label(), locale));
    return out;
  }

  public boolean hasField(String fieldName) {
    return fields.stream().anyMatch(f -> f.name().equals(fieldName));
  }
}
