/*
 * FrescoKit core. Do not edit (CLAUDE.md): change a module's behaviour in its service in
 * custom/modules/<name>/.
 *
 * The collection contract (`/api/admin/collections/<name>`) for one module, as the engine does it
 * on Express (@frescokit/api collections.ts): items are JSON documents in the engine's `entries`
 * table, saved whole in one language at a time, with revisions and the activity log in the
 * engine's tables and shape. So the engine's public reads, references from other collections and
 * the page builder see the module's items as they see any other. Rich text arrives sanitised by
 * the engine. The spec suite runs the same tests here and on the engine.
 *
 * The hooks (beforeSave, beforePublish, afterSave, afterDelete) are this stack's counterpart of
 * the engine's entry hooks (core/HOOKS.md): override them in the module's service.
 */
package frescokit.core;

import static frescokit.core.Json.at;

import java.sql.ResultSet;
import java.sql.SQLException;
import java.time.OffsetDateTime;
import java.time.ZoneOffset;
import java.time.format.DateTimeFormatter;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.jdbc.core.simple.JdbcClient;

public abstract class CollectionService {
  private static final Logger log = LoggerFactory.getLogger(CollectionService.class);
  private static final DateTimeFormatter ISO = DateTimeFormatter.ofPattern("yyyy-MM-dd'T'HH:mm:ss.SSS'Z'");
  private static final String COLUMNS = "id, collection, slug, data::text AS data, sort, published, updated_at";

  protected final ModuleDef module;
  protected final JdbcClient jdbc;
  protected final SiteContext site;

  protected CollectionService(ModuleDef module, ModuleKit kit) {
    this.module = module;
    this.jdbc = kit.jdbc();
    this.site = kit.site();
  }

  /** The collection's name in the API; its permission is {@code collection:<name>}. */
  public String collection() {
    return module.name();
  }

  public String permission() {
    return "collection:" + module.name();
  }

  /** An item as stored. */
  public record Row(
      long id, String collection, String slug, Object data, int sort, boolean published, OffsetDateTime updatedAt) {}

  /**
   * What the hooks see: the item's ID (null before it is created), its data as it will be stored,
   * whether it is published, whether it was just created, and who saves it.
   */
  public record EntryEvent(
      String collection, Long id, Map<String, Object> data, boolean published, boolean created, EngineUser user) {}

  // ---------- hooks: override them in the module's service

  /** Before an item is saved: return the data to store (the event's to keep it), or throw a Refusal. */
  protected Map<String, Object> beforeSave(EntryEvent e) {
    return e.data();
  }

  /** Before an item goes online (created published, or published again): throw a Refusal to stop it. */
  protected void beforePublish(EntryEvent e) {}

  /** After an item is saved. A failure here is logged, the save stands. */
  protected void afterSave(EntryEvent e) {}

  /** After an item is deleted, with its last data. A failure here is logged. */
  protected void afterDelete(EntryEvent e) {}

  // ---------- the contract

  /**
   * Every item, in order ({@code ?locale=} for one language). Without the module's permission, what
   * a reference picker shows: the ID, slug and title of the published ones.
   */
  public List<Map<String, Object>> list(EngineRequest req) {
    String locale = editLocale(req);
    boolean full = req.user().can(permission());
    return jdbc.sql("SELECT " + COLUMNS + " FROM entries WHERE collection = ? ORDER BY sort ASC, id ASC")
        .param(collection())
        .query(this::row)
        .list()
        .stream()
        .filter(r -> full || r.published())
        .map(r -> full ? out(r, true, locale) : pick(out(r, true, locale)))
        .toList();
  }

  private Map<String, Object> pick(Map<String, Object> item) {
    Map<String, Object> out = new LinkedHashMap<>();
    for (String k : List.of("id", "slug", module.titleField())) out.put(k, item.get(k));
    return out;
  }

  public Map<String, Object> get(EngineRequest req, long id) {
    return out(find(id), true, editLocale(req));
  }

  public Map<String, Object> create(EngineRequest req, Object body) {
    Clean c = clean(req, body, null, null);
    int max = jdbc.sql("SELECT coalesce(max(sort), 0)::int FROM entries WHERE collection = ?")
        .param(collection())
        .query(Integer.class)
        .single();
    Row row = fillSlug(jdbc.sql("INSERT INTO entries (collection, slug, data, sort, published, updated_by)"
            + " VALUES (?, ?, ?::jsonb, ?, ?, ?) RETURNING " + COLUMNS)
        .params(collection(), c.slug, Json.write(c.data), max + 1, c.published, req.user().email())
        .query(this::row)
        .single());
    logEntry(req, "entry.create", row, Map.of("published", c.published));
    after(req, row, true);
    return out(row, true, editLocale(req));
  }

  /** {@code { ids }} in their new order. */
  public Map<String, Object> reorder(EngineRequest req, Object body) {
    List<?> ids = at(body, "ids") instanceof List<?> l ? l : List.of();
    for (int i = 0; i < ids.size(); i++)
      jdbc.sql("UPDATE entries SET sort = ? WHERE id = ? AND collection = ?")
          .params(i + 1, number(ids.get(i)), collection())
          .update();
    audit(req, "entry.reorder", null, Text.label(module.label(), site.defaultLocale()), Map.of("count", ids.size()));
    return Map.of("ok", true);
  }

  /** The item saved whole (in one language with {@code ?locale=}). */
  public Map<String, Object> update(EngineRequest req, long id, Object body) {
    Row prev = find(id);
    Clean c = clean(req, body, id, prev);
    saveRevision("entry", String.valueOf(id), prev.data(), req.user().email());
    Row row = fillSlug(jdbc.sql("UPDATE entries SET data = ?::jsonb, slug = ?, published = ?, updated_at = now(),"
            + " updated_by = ? WHERE id = ? RETURNING " + COLUMNS)
        .params(Json.write(c.data), c.slug, c.published, req.user().email(), id)
        .query(this::row)
        .single());
    List<String> changes = changedKeys(prev.data(), row.data(), module.fieldLabels(site.defaultLocale()));
    if (c.published != prev.published()) logEntry(req, c.published ? "entry.publish" : "entry.unpublish", row, Map.of());
    if (!changes.isEmpty()) logEntry(req, "entry.update", row, Map.of("changes", changes));
    after(req, row, false);
    return out(row, true, editLocale(req));
  }

  /** An unpublished copy, "(copy)" added to its title in each of its languages. */
  public Map<String, Object> duplicate(EngineRequest req, long id) {
    Row src = find(id);
    Map<String, Object> data = new LinkedHashMap<>(asMap(src.data()));
    Object title = at(data, module.titleField());
    if (title instanceof Map<?, ?> m) {
      Map<String, Object> t = new LinkedHashMap<>();
      m.forEach((l, v) -> t.put((String) l, Json.string(v) + " (" + site.copySuffix((String) l) + ")"));
      data.put(module.titleField(), t);
    } else {
      data.put(module.titleField(), Json.string(title) + " (" + site.copySuffix(site.defaultLocale()) + ")");
    }
    if (Json.truthy(at(data, "slug"))) {
      String stamp = Long.toString(System.currentTimeMillis(), 36);
      data.put("slug", Json.string(data.get("slug")) + "-" + stamp.substring(Math.max(0, stamp.length() - 4)));
    }
    Object slug = at(data, "slug");
    Row row = jdbc.sql("INSERT INTO entries (collection, slug, data, sort, published, updated_by)"
            + " VALUES (?, ?, ?::jsonb, ?, false, ?) RETURNING " + COLUMNS)
        .params(collection(), Json.isNullish(slug) ? null : Json.string(slug), Json.write(data), src.sort() + 1,
            req.user().email())
        .query(this::row)
        .single();
    logEntry(req, "entry.duplicate", row, Map.of("from", Text.plain(entryTitle(src.data()))));
    return out(row, false, null);
  }

  public Map<String, Object> remove(EngineRequest req, long id) {
    List<Row> found = jdbc.sql("SELECT " + COLUMNS + " FROM entries WHERE id = ? AND collection = ?")
        .params(id, collection())
        .query(this::row)
        .list();
    if (!found.isEmpty()) {
      Row prev = found.get(0);
      saveRevision("deleted-entry", collection(), prev.data(), req.user().email());
      jdbc.sql("DELETE FROM entries WHERE id = ? AND collection = ?").params(prev.id(), collection()).update();
      logEntry(req, "entry.delete", prev, Map.of());
      try {
        afterDelete(new EntryEvent(collection(), prev.id(), asMap(prev.data()), prev.published(), false, req.user()));
      } catch (RuntimeException e) {
        log.error("{}: afterDelete failed", collection(), e);
      }
    }
    return Map.of("ok", true);
  }

  // ---------- inside

  private record Clean(Map<String, Object> data, String slug, boolean published) {}

  /** The item to store: the request merged over what is stored, then the hooks. */
  private Clean clean(EngineRequest req, Object body, Long id, Row stored) {
    Map<String, Object> raw = new LinkedHashMap<>(body instanceof Map<?, ?> ? asMap(body) : Map.of());
    Object pub = raw.remove("_published");
    raw.remove("id");
    raw.remove("_sort");
    raw.remove("_updatedAt");
    boolean published = !Boolean.FALSE.equals(pub);
    String locale = editLocale(req);
    Object merged = locale == null ? raw : Locales.merge(module.fields(), raw, stored == null ? null : stored.data(),
        locale, site);
    Map<String, Object> data = asMap(Locales.normalize(module.fields(), merged, site));
    withSlug(data);
    String section = permission();
    EntryEvent event = new EntryEvent(collection(), id, data, published, id == null, req.user());
    Map<String, Object> hooked = refusable(req, "entry.beforeSave", section, id, data, () -> beforeSave(event));
    if (hooked != null && hooked != data) data = asMap(Locales.normalize(module.fields(), new LinkedHashMap<>(hooked), site));
    String slug = withSlug(data);
    if (published && (stored == null || !stored.published())) {
      EntryEvent publishing = new EntryEvent(collection(), id, data, true, id == null, req.user());
      refusable(req, "entry.beforePublish", section, id, data, () -> {
        beforePublish(publishing);
        return null;
      });
    }
    return new Clean(data, slug, published);
  }

  private interface Hook {
    Map<String, Object> run();
  }

  /** A hook's refusal is written to the activity log, then sent to the user. */
  private Map<String, Object> refusable(
      EngineRequest req, String hook, String section, Long id, Map<String, Object> data, Hook run) {
    try {
      return run.run();
    } catch (Refusal e) {
      audit(req, "hook.refuse", id, Text.plain(entryTitle(data)), Map.of("hook", hook, "message", e.getMessage()));
      throw e;
    }
  }

  /** The slug of an item, for modules with a {@code slug} field: the one given, else one from the title. */
  private String withSlug(Map<String, Object> data) {
    if (!module.hasField("slug")) return null;
    Object given = at(data, "slug");
    String s = Text.slugify(given instanceof String g && !g.isEmpty() ? g : entryTitle(data));
    data.put("slug", s);
    return s;
  }

  /** An empty slug becomes the item's ID (DECISIONS.md D6). */
  private Row fillSlug(Row row) {
    if (!"".equals(row.slug())) return row;
    String id = String.valueOf(row.id());
    return jdbc.sql("UPDATE entries SET slug = ?, data = data || ?::jsonb WHERE id = ? RETURNING " + COLUMNS)
        .params(id, Json.write(Map.of("slug", id)), row.id())
        .query(this::row)
        .single();
  }

  private void after(EngineRequest req, Row row, boolean created) {
    try {
      afterSave(new EntryEvent(collection(), row.id(), asMap(row.data()), row.published(), created, req.user()));
    } catch (RuntimeException e) {
      log.error("{}: afterSave failed", collection(), e);
    }
  }

  /**
   * A field's value as text in the site's default language: a translated field holds one value per
   * language ({ fr: …, en: … }), and this picks one, as the public site would.
   */
  protected String text(Object value) {
    Object v = Locales.pick(value, site.defaultLocale(), site, null);
    return v == null ? "" : Json.string(v);
  }

  /** The item's title in the default language, as text. */
  protected String entryTitle(Object data) {
    Object v = at(data, module.titleField());
    Object s = Locales.pick(v == Json.MISSING ? null : v, site.defaultLocale(), site, null);
    return s instanceof String t ? t : "";
  }

  private Row find(long id) {
    return jdbc.sql("SELECT " + COLUMNS + " FROM entries WHERE collection = ? AND id = ?")
        .params(collection(), id)
        .query(this::row)
        .optional()
        .orElseThrow(() -> new ApiException(404, "not_found"));
  }

  private String editLocale(EngineRequest req) {
    String[] values = req.http().getParameterValues("locale");
    if (values == null) return null;
    if (values.length != 1 || !site.hasLocale(values[0]))
      throw new ApiException(400, "locale_unknown", null, Map.of("field", "locale"));
    return values[0];
  }

  /** An item as the API returns it; with {@code locale}, its fields in that language only. */
  private Map<String, Object> out(Row r, boolean withFields, String locale) {
    Object data = withFields && locale != null ? Locales.forLocale(module.fields(), r.data(), locale, site) : r.data();
    Map<String, Object> out = new LinkedHashMap<>(asMap(data));
    out.put("id", r.id());
    out.put("slug", r.slug() != null ? r.slug() : at(r.data(), "slug") == Json.MISSING ? null : at(r.data(), "slug"));
    out.put("_published", r.published());
    out.put("_sort", r.sort());
    out.put("_updatedAt", r.updatedAt() == null ? null : ISO.format(r.updatedAt().withOffsetSameInstant(ZoneOffset.UTC)));
    return out;
  }

  private Row row(ResultSet rs, int n) throws SQLException {
    return new Row(
        rs.getLong("id"),
        rs.getString("collection"),
        rs.getString("slug"),
        Json.read(rs.getString("data")),
        rs.getInt("sort"),
        rs.getBoolean("published"),
        rs.getObject("updated_at", OffsetDateTime.class));
  }

  private void saveRevision(String kind, String ref, Object data, String by) {
    jdbc.sql("INSERT INTO revisions (kind, ref, data, created_by) VALUES (?, ?, ?::jsonb, ?)")
        .params(kind, ref, Json.write(data), by)
        .update();
    // keep the 30 most recent revisions per document
    jdbc.sql("DELETE FROM revisions WHERE kind = ? AND ref = ? AND id NOT IN ("
            + "SELECT id FROM revisions WHERE kind = ? AND ref = ? ORDER BY created_at DESC LIMIT 30)")
        .params(kind, ref, kind, ref)
        .update();
  }

  private void logEntry(EngineRequest req, String action, Row row, Map<String, Object> details) {
    Map<String, Object> d = new LinkedHashMap<>();
    String label = Text.label(module.label(), site.defaultLocale());
    d.put("collection", label.isEmpty() ? row.collection() : label);
    d.putAll(details);
    String title = Text.plain(entryTitle(row.data()));
    audit(req, action, row.id(), title.isEmpty() ? "#" + row.id() : title, d);
  }

  /** A line of the activity log; writing it never fails the request. */
  private void audit(EngineRequest req, String action, Long targetId, String targetLabel, Map<String, Object> details) {
    try {
      EngineUser u = req.user();
      String agent = req.userAgent();
      jdbc.sql("INSERT INTO audit_logs (user_id, user_email, user_name, action, section, target_id, target_label,"
              + " details, ip, user_agent) VALUES (?, ?, ?, ?, ?, ?, ?, ?::jsonb, ?, ?)")
          .params(u.id(), u.email(), u.name(), action, permission(), targetId == null ? null : String.valueOf(targetId),
              targetLabel, Json.write(details), req.ip(), agent.length() > 300 ? agent.substring(0, 300) : agent)
          .update();
    } catch (RuntimeException e) {
      log.error("audit log failed: {}", e.getMessage());
    }
  }

  /** Labels of the top-level keys that differ between two documents. */
  private static List<String> changedKeys(Object before, Object after, Map<String, String> labels) {
    Map<String, Object> a = before instanceof Map<?, ?> ? asMap(before) : Map.of();
    Map<String, Object> b = after instanceof Map<?, ?> ? asMap(after) : Map.of();
    List<String> keys = new ArrayList<>(a.keySet());
    for (String k : b.keySet()) if (!keys.contains(k)) keys.add(k);
    List<String> out = new ArrayList<>();
    for (String k : keys) {
      if (Json.same(at(a, k), at(b, k))) continue;
      String label = labels.getOrDefault(k, k);
      if (!out.contains(label)) out.add(label);
    }
    return out;
  }

  private static long number(Object v) {
    if (v instanceof Number n) return n.longValue();
    try {
      return Long.parseLong(Json.string(v).strip());
    } catch (NumberFormatException e) {
      return 0;
    }
  }

  @SuppressWarnings("unchecked")
  private static Map<String, Object> asMap(Object v) {
    return v instanceof Map<?, ?> ? (Map<String, Object>) v : new LinkedHashMap<>();
  }
}
