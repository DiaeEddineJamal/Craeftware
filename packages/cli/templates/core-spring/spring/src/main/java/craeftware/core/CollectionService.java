/*
 * Craeftware core. Do not edit (CLAUDE.md): change a module's behaviour in its service in
 * custom/modules/<name>/.
 *
 * The collection contract (`/api/admin/collections/<name>`) for one module, as the engine does it
 * on Express (@craeftware/api collections.ts): items are JSON documents in the engine's `entries`
 * table, saved whole in one language at a time, with revisions and the activity log in the
 * engine's tables and shape. So the engine's public reads, references from other collections and
 * the page builder see the module's items as they see any other. Rich text arrives sanitised by
 * the engine. The spec suite runs the same tests here and on the engine.
 *
 * Drafts, as in the engine (drafts.ts): an item's own columns are what is on the site, `draft` holds
 * the work not published yet, and an item off the site has its work in its own columns.
 *
 * The hooks (beforeSave, beforePublish, afterSave, afterDelete) are this stack's counterpart of
 * the engine's entry hooks (core/HOOKS.md): override them in the module's service.
 */
package craeftware.core;

import static craeftware.core.Json.at;

import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.sql.ResultSet;
import java.sql.SQLException;
import java.time.OffsetDateTime;
import java.time.ZoneOffset;
import java.time.format.DateTimeFormatter;
import java.util.ArrayList;
import java.util.Base64;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.TreeMap;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.jdbc.core.simple.JdbcClient;

public abstract class CollectionService {
  private static final Logger log = LoggerFactory.getLogger(CollectionService.class);
  private static final DateTimeFormatter ISO = DateTimeFormatter.ofPattern("yyyy-MM-dd'T'HH:mm:ss.SSS'Z'");
  private static final String COLUMNS = "id, collection, slug, data::text AS data, sort, published, updated_at,"
      + " updated_by, draft::text AS draft, draft_at, draft_by, published_at, version";
  /** What the API adds to an item, never part of its fields. */
  private static final List<String> ADDED =
      List.of("id", "_published", "_sort", "_updatedAt", "_status", "_slug", "_base");

  protected final ModuleDef module;
  protected final JdbcClient jdbc;
  private final ModuleKit kit;
  protected final SiteContext site;

  protected CollectionService(ModuleDef module, ModuleKit kit) {
    this.module = module;
    this.jdbc = kit.jdbc();
    this.kit = kit;
    this.site = kit.site();
  }

  /** The collection's name in the API; its permission is {@code collection:<name>}. */
  public String collection() {
    return module.name();
  }

  public String permission() {
    return "collection:" + module.name();
  }

  /** An item as stored: {@code data} is what the site shows when it is published, {@code draft} the work waiting. */
  public record Row(
      long id, String collection, String slug, Object data, int sort, boolean published, OffsetDateTime updatedAt,
      String updatedBy, Object draft, OffsetDateTime draftAt, String draftBy, OffsetDateTime publishedAt, int version) {
    /** What is being worked on: the draft, or the data when there is none. */
    public Object work() {
      return draft != null ? draft : data;
    }

    /** published, changed (a draft waits), draft (never published) or offline (taken off the site). */
    public String state() {
      if (!published) return publishedAt != null ? "offline" : "draft";
      return draft != null ? "changed" : "published";
    }

    String by() {
      return draft != null ? draftBy : updatedBy;
    }

    OffsetDateTime at() {
      return draft != null ? draftAt : updatedAt;
    }
  }

  /**
   * What the hooks see: the item's ID (null before it is created), its data as it will be stored,
   * whether it is on the site (before a save: whether this save puts it there), whether it was
   * just created, and who saves it.
   */
  public record EntryEvent(
      String collection, Long id, Map<String, Object> data, boolean published, boolean created, EngineUser user) {}

  // ---------- hooks: override them in the module's service

  /**
   * Before an item is saved: return the data to store (the event's to keep it), or throw a Refusal.
   * Runs for a draft ({@code published} false) and again when it is published ({@code published} true),
   * not when the item is taken off the site.
   */
  protected Map<String, Object> beforeSave(EntryEvent e) {
    return e.data();
  }

  /** Before an item that is off the site goes online: throw a Refusal to stop it. */
  protected void beforePublish(EntryEvent e) {}

  /**
   * After an item is saved, published or taken off the site. Not for a draft of an item on the site:
   * nothing the site shows changed. A failure here is logged, the save stands.
   */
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
        .map(r -> full ? out(r, true, locale) : pick(out(r, true, locale, r.data())))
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

  /** A new item, off the site until it is published ({@code _published: true} publishes it at once). */
  public Map<String, Object> create(EngineRequest req, Object body) {
    return out(write(req, null, body, fields(body), order(body)), true, editLocale(req));
  }

  /** {@code { ids }} in their new order, which the site follows at once: an order has no draft. */
  public Map<String, Object> reorder(EngineRequest req, Object body) {
    List<?> ids = at(body, "ids") instanceof List<?> l ? l : List.of();
    for (int i = 0; i < ids.size(); i++)
      jdbc.sql("UPDATE entries SET sort = ? WHERE id = ? AND collection = ?")
          .params(i + 1, number(ids.get(i)), collection())
          .update();
    audit(req, "entry.reorder", null, Text.label(module.label(), site.defaultLocale()), Map.of("count", ids.size()));
    return Map.of("ok", true);
  }

  /**
   * The item saved whole (in one language with {@code ?locale=}). A change to one on the site is
   * kept as a draft; {@code _published} true or false publishes it, or takes it off, at once.
   */
  public Map<String, Object> update(EngineRequest req, long id, Object body) {
    return out(write(req, find(id), body, fields(body), order(body)), true, editLocale(req));
  }

  /** Puts the item on the site, with its draft. */
  public Map<String, Object> publish(EngineRequest req, long id, Object body) {
    return out(write(req, find(id), body, null, Go.LIVE), true, editLocale(req));
  }

  /** Takes the item off the site. Its draft is kept. */
  public Map<String, Object> unpublish(EngineRequest req, long id, Object body) {
    return out(write(req, find(id), body, null, Go.OFFLINE), true, editLocale(req));
  }

  /** Drops the draft: back to what is on the site. It stays in the history. */
  public Map<String, Object> discard(EngineRequest req, long id, Object body) {
    Row prev = find(id);
    String locale = editLocale(req);
    if (prev.draft() == null) return out(prev, true, locale);
    checkBase(body, prev, locale);
    Row row = jdbc.sql("UPDATE entries SET draft = NULL, draft_at = NULL, draft_by = NULL, version = version + 1"
            + " WHERE id = ? AND version = ? RETURNING " + COLUMNS)
        .params(id, prev.version())
        .query(this::row)
        .optional()
        .orElseThrow(() -> conflict(find(id), locale));
    logEntry(req, "entry.discard", row, Map.of());
    return out(row, true, locale);
  }

  /** An unpublished copy, "(copy)" added to its title in each of its languages. */
  public Map<String, Object> duplicate(EngineRequest req, long id) {
    Row src = find(id);
    Map<String, Object> data = new LinkedHashMap<>(asMap(src.work()));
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
    logEntry(req, "entry.duplicate", row, Map.of("from", Text.plain(entryTitle(src.work()))));
    return out(row, false, null);
  }

  /** To the bin, which the engine shows and gives back from. */
  public Map<String, Object> remove(EngineRequest req, long id) {
    List<Row> found = jdbc.sql("SELECT " + COLUMNS + " FROM entries WHERE id = ? AND collection = ?")
        .params(id, collection())
        .query(this::row)
        .list();
    if (!found.isEmpty()) {
      Row prev = found.get(0);
      Map<String, Object> meta = new LinkedHashMap<>();
      meta.put("id", prev.id());
      meta.put("sort", prev.sort());
      meta.put("published_at", iso(prev.publishedAt()));
      kit.tx().executeWithoutResult(t -> {
        insertVersion("deleted-entry", collection(), prev.work(), req.user().email(), meta);
        trim("deleted-entry", collection(), 100);
        jdbc.sql("DELETE FROM entries WHERE id = ? AND collection = ?").params(prev.id(), collection()).update();
      });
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

  /** Where a write takes the item: on the site, off it, or (null) nowhere: it stays where it is. */
  private enum Go { LIVE, OFFLINE }

  private static Go order(Object body) {
    Object p = at(body, "_published");
    return Boolean.TRUE.equals(p) ? Go.LIVE : Boolean.FALSE.equals(p) ? Go.OFFLINE : null;
  }

  private static Map<String, Object> fields(Object body) {
    Map<String, Object> out = new LinkedHashMap<>(body instanceof Map<?, ?> ? asMap(body) : Map.of());
    ADDED.forEach(out::remove);
    return out;
  }

  /** Stores an item; {@code incoming} null: its draft as it is. */
  private Row write(EngineRequest req, Row prev, Object body, Map<String, Object> incoming, Go go) {
    String locale = editLocale(req);
    if (prev != null) checkBase(body, prev, locale);
    boolean live = go == Go.LIVE;
    // taking an item off the site is always possible: its draft was checked when it was saved
    boolean asIs = go == Go.OFFLINE && prev != null && incoming == null;
    Map<String, Object> data = asIs ? new LinkedHashMap<>(asMap(prev.work())) : clean(req, prev, incoming, live);
    Object before = prev == null ? null : prev.work();
    boolean asDraft = prev != null && prev.published() && go == null;
    String by = req.user().email();
    Row row = kit.tx().execute(t -> {
      Row r;
      if (prev == null) {
        int max = jdbc.sql("SELECT coalesce(max(sort), 0)::int FROM entries WHERE collection = ?")
            .param(collection())
            .query(Integer.class)
            .single();
        r = fillSlug(jdbc.sql("INSERT INTO entries (collection, slug, data, sort, published, published_at, updated_by)"
                + " VALUES (?, ?, ?::jsonb, ?, ?, CASE WHEN ? THEN now() END, ?) RETURNING " + COLUMNS)
            .params(collection(), slugOf(data), Json.write(data), max + 1, live, live, by)
            .query(this::row)
            .single());
        if (module.hasField("slug")) data.put("slug", r.slug());
      } else if (asDraft) {
        // back to what is on the site: no draft
        String draft = same(data, prev.data()) ? null : Json.write(data);
        r = jdbc.sql("UPDATE entries SET draft = ?::jsonb, draft_at = CASE WHEN ? THEN now() END, draft_by = ?,"
                + " version = version + 1 WHERE id = ? AND version = ? RETURNING " + COLUMNS)
            .params(draft, draft != null, draft == null ? null : by, prev.id(), prev.version())
            .query(this::row)
            .optional()
            .orElse(null);
      } else {
        r = jdbc.sql("UPDATE entries SET data = ?::jsonb, slug = ?, published = ?, draft = NULL, draft_at = NULL,"
                + " draft_by = NULL, published_at = CASE WHEN ? THEN now() ELSE published_at END, updated_at = now(),"
                + " updated_by = ?, version = version + 1 WHERE id = ? AND version = ? RETURNING " + COLUMNS)
            .params(Json.write(data), slugOf(data), live, live, by, prev.id(), prev.version())
            .query(this::row)
            .optional()
            .orElse(null);
      }
      if (r == null) return null;
      saveVersion(r.id(), prev, data, by, locale);
      if (live) markPublished(r.id(), data, by);
      return r;
    });
    // someone else's save came first
    if (row == null) throw conflict(find(prev.id()), locale);

    List<String> changes = changedKeys(before, data, module.fieldLabels(site.defaultLocale()));
    if (prev == null) logEntry(req, "entry.create", row, Map.of("published", live));
    else if (!changes.isEmpty()) logEntry(req, "entry.update", row, Map.of("changes", changes));
    if (prev != null && live) logEntry(req, "entry.publish", row, Map.of());
    if (prev != null && prev.published() && go == Go.OFFLINE) logEntry(req, "entry.unpublish", row, Map.of());
    if (!asDraft) after(req, row, prev == null);
    return row;
  }

  /** The item to store: the request merged over the draft, then the hooks. */
  private Map<String, Object> clean(EngineRequest req, Row prev, Map<String, Object> incoming, boolean live) {
    Long id = prev == null ? null : prev.id();
    String locale = editLocale(req);
    Map<String, Object> data;
    if (incoming == null) data = new LinkedHashMap<>(asMap(prev.work()));
    else {
      Object merged = locale == null ? incoming : Locales.merge(module.fields(), incoming,
          prev == null ? null : prev.work(), locale, site);
      data = asMap(Locales.normalize(module.fields(), merged, site));
    }
    withSlug(data, id);
    String section = permission();
    Map<String, Object> given = data;
    EntryEvent event = new EntryEvent(collection(), id, given, live, id == null, req.user());
    Map<String, Object> hooked = refusable(req, "entry.beforeSave", section, id, given, () -> beforeSave(event));
    if (hooked != null && hooked != given)
      data = asMap(Locales.normalize(module.fields(), new LinkedHashMap<>(hooked), site));
    withSlug(data, id);
    if (live && (prev == null || !prev.published())) {
      EntryEvent publishing = new EntryEvent(collection(), id, data, true, id == null, req.user());
      refusable(req, "entry.beforePublish", section, id, data, () -> {
        beforePublish(publishing);
        return null;
      });
    }
    return data;
  }

  // ---------- two people editing: an editor sends back the fingerprint of what it was given

  private Object view(Row r, String locale) {
    return locale == null ? r.work() : Locales.forLocale(module.fields(), r.work(), locale, site);
  }

  /** Refuses (409) when the item is no longer the one the editor was given, saying who changed it and what. */
  private void checkBase(Object body, Row prev, String locale) {
    if (at(body, "_base") instanceof String given && !given.isEmpty() && !given.equals(fingerprint(view(prev, locale))))
      throw conflict(prev, locale);
  }

  private ApiException conflict(Row now, String locale) {
    Version v = last("entry", String.valueOf(now.id()));
    String by = v != null && v.by() != null ? v.by() : now.by() != null ? now.by() : "";
    Object changes = v == null ? List.of() : at(v.meta(), "changes");
    Map<String, Object> extra = new LinkedHashMap<>();
    extra.put("code", "edit_conflict");
    extra.put("base", fingerprint(view(now, locale)));
    extra.put("by", by);
    extra.put("at", iso(v != null ? v.at() : now.at()));
    extra.put("changes", changes instanceof List<?> ? changes : List.of());
    return new ApiException(409, by.isEmpty() ? "edit_conflict_unknown" : "edit_conflict", Map.of("by", by), extra);
  }

  /** JSON with sorted keys: PostgreSQL's jsonb doesn't keep their order. */
  private static Object sorted(Object v) {
    if (v instanceof Map<?, ?> m) {
      Map<String, Object> out = new TreeMap<>();
      m.forEach((k, x) -> out.put((String) k, sorted(x)));
      return out;
    }
    if (v instanceof List<?> l) {
      List<Object> out = new ArrayList<>();
      for (Object x : l) out.add(sorted(x));
      return out;
    }
    return v;
  }

  private static boolean same(Object a, Object b) {
    return Json.write(sorted(a)).equals(Json.write(sorted(b)));
  }

  private static String fingerprint(Object v) {
    try {
      byte[] hash = MessageDigest.getInstance("SHA-256").digest(Json.write(sorted(v)).getBytes(StandardCharsets.UTF_8));
      return Base64.getUrlEncoder().withoutPadding().encodeToString(hash).substring(0, 22);
    } catch (NoSuchAlgorithmException e) {
      throw new IllegalStateException(e);
    }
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

  /**
   * The slug of an item, for modules with a {@code slug} field: the one given, else one from the
   * title, else its ID once it has one.
   */
  private void withSlug(Map<String, Object> data, Long id) {
    if (!module.hasField("slug")) return;
    Object given = at(data, "slug");
    String s = Text.slugify(given instanceof String g && !g.isEmpty() ? g : entryTitle(data));
    data.put("slug", s.isEmpty() && id != null ? String.valueOf(id) : s);
  }

  private String slugOf(Map<String, Object> data) {
    return module.hasField("slug") ? Json.string(at(data, "slug")) : null;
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

  /**
   * An item as the API returns it: its draft, or what is on the site when there is none; with
   * {@code locale}, its fields in that language only.
   */
  private Map<String, Object> out(Row r, boolean withFields, String locale) {
    return out(r, withFields, locale, r.work());
  }

  private Map<String, Object> out(Row r, boolean withFields, String locale, Object from) {
    Object data = withFields && locale != null ? Locales.forLocale(module.fields(), from, locale, site) : from;
    Map<String, Object> out = new LinkedHashMap<>(asMap(data));
    Object own = at(from, "slug") == Json.MISSING ? null : at(from, "slug");
    boolean draft = from != r.data();
    out.put("id", r.id());
    out.put("slug", draft ? own != null ? own : r.slug() : r.slug() != null ? r.slug() : own);
    out.put("_published", r.published());
    out.put("_sort", r.sort());
    out.put("_updatedAt", iso(r.at()));
    Map<String, Object> status = new LinkedHashMap<>();
    status.put("state", r.state());
    status.put("updatedAt", iso(r.at()));
    status.put("updatedBy", r.by());
    status.put("publishedAt", iso(r.publishedAt()));
    out.put("_status", status);
    Object live = at(r.data(), "slug") == Json.MISSING ? null : at(r.data(), "slug");
    out.put("_slug", !r.published() ? null : r.slug() != null ? r.slug() : live);
    out.put("_base", fingerprint(data));
    return out;
  }

  private static String iso(OffsetDateTime t) {
    return t == null ? null : ISO.format(t.withOffsetSameInstant(ZoneOffset.UTC));
  }

  private Row row(ResultSet rs, int n) throws SQLException {
    String draft = rs.getString("draft");
    return new Row(
        rs.getLong("id"),
        rs.getString("collection"),
        rs.getString("slug"),
        Json.read(rs.getString("data")),
        rs.getInt("sort"),
        rs.getBoolean("published"),
        rs.getObject("updated_at", OffsetDateTime.class),
        rs.getString("updated_by"),
        draft == null ? null : Json.read(draft),
        rs.getObject("draft_at", OffsetDateTime.class),
        rs.getString("draft_by"),
        rs.getObject("published_at", OffsetDateTime.class),
        rs.getInt("version"));
  }

  // ---------- versions, in the engine's shape (drafts.ts)

  private record Version(long id, Object data, Object meta, String by, OffsetDateTime at) {}

  private Version last(String kind, String ref) {
    return jdbc.sql("SELECT id, data::text AS data, meta::text AS meta, created_by, created_at FROM revisions"
            + " WHERE kind = ? AND ref = ? ORDER BY id DESC LIMIT 1")
        .params(kind, ref)
        .query((rs, n) -> new Version(
            rs.getLong("id"),
            Json.read(rs.getString("data")),
            Json.read(rs.getString("meta")),
            rs.getString("created_by"),
            rs.getObject("created_at", OffsetDateTime.class)))
        .optional()
        .orElse(null);
  }

  private void insertVersion(String kind, String ref, Object data, String by, Map<String, Object> meta) {
    jdbc.sql("INSERT INTO revisions (kind, ref, data, created_by, meta) VALUES (?, ?, ?::jsonb, ?, ?::jsonb)")
        .params(kind, ref, Json.write(data), by, Json.write(meta))
        .update();
  }

  private void trim(String kind, String ref, int keep) {
    jdbc.sql("DELETE FROM revisions WHERE kind = ? AND ref = ? AND id NOT IN ("
            + "SELECT id FROM revisions WHERE kind = ? AND ref = ? ORDER BY id DESC LIMIT " + keep + ")")
        .params(kind, ref, kind, ref)
        .update();
  }

  /** A version for a save; the state before it too, when the history doesn't hold it. */
  private void saveVersion(long id, Row prev, Object data, String by, String locale) {
    Object before = prev == null ? null : prev.work();
    if (prev != null && same(before, data)) return;
    String ref = String.valueOf(id);
    Version v = last("entry", ref);
    if (prev != null && (v == null || !same(v.data(), before)))
      insertVersion("entry", ref, before, prev.by(),
          Map.of("changes", List.of(), "original", v == null && prev.by() == null));
    Map<String, Object> meta = new LinkedHashMap<>();
    meta.put("changes", prev == null ? List.of() : changedKeys(before, data, Map.of()));
    meta.put("locale", locale);
    insertVersion("entry", ref, data, by, meta);
    trim("entry", ref, 30);
  }

  /** Marks the version that went on the site, adding it when a hook changed it or none was kept. */
  private void markPublished(long id, Object data, String by) {
    String ref = String.valueOf(id);
    String now = iso(OffsetDateTime.now());
    Version v = last("entry", ref);
    if (v != null && same(v.data(), data))
      jdbc.sql("UPDATE revisions SET meta = meta || ?::jsonb WHERE id = ?")
          .params(Json.write(Map.of("published", now)), v.id())
          .update();
    else {
      insertVersion("entry", ref, data, by, Map.of("changes", List.of(), "published", now));
      trim("entry", ref, 30);
    }
  }

  private void logEntry(EngineRequest req, String action, Row row, Map<String, Object> details) {
    Map<String, Object> d = new LinkedHashMap<>();
    String label = Text.label(module.label(), site.defaultLocale());
    d.put("collection", label.isEmpty() ? row.collection() : label);
    d.putAll(details);
    String title = Text.plain(entryTitle(row.work()));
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
      if (at(a, k) != Json.MISSING && at(b, k) != Json.MISSING && same(at(a, k), at(b, k))) continue;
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
