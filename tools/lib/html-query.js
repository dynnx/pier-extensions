// Copied from HarborMac/src/lib/manga/plugins/sandbox.ts (selector engine) by tools/sync-from-harbor.mjs. Do not edit here.
export function makeDocument(tree) {
  function isEl(node) { return node != null && typeof node === "object" && typeof node.t === "string"; }
  function children(node) { return isEl(node) && Array.isArray(node.c) ? node.c : []; }

  function classList(node) {
    var cls = node.a && node.a["class"];
    if (!cls) return [];
    return String(cls).split(/\s+/).filter(Boolean);
  }

  function collectText(node) {
    if (!isEl(node)) return typeof node.x === "string" ? node.x : "";
    var kids = children(node), s = "";
    for (var i = 0; i < kids.length; i++) s += collectText(kids[i]);
    return s;
  }

  function descendants(node, out) {
    var kids = children(node);
    for (var i = 0; i < kids.length; i++) {
      var k = kids[i];
      if (isEl(k)) { out.push(k); descendants(k, out); }
    }
    return out;
  }

  function elementChildren(node) {
    var kids = children(node), out = [];
    for (var i = 0; i < kids.length; i++) if (isEl(kids[i])) out.push(kids[i]);
    return out;
  }

  function parseAttr(inner) {
    var ops = ["*=", "^=", "$=", "~=", "="];
    for (var k = 0; k < ops.length; k++) {
      var op = ops[k];
      var idx = inner.indexOf(op);
      if (idx >= 0) {
        var name = inner.slice(0, idx).trim();
        var val = inner.slice(idx + op.length).trim().replace(/^["']|["']$/g, "");
        return { name: name.toLowerCase(), op: op, value: val };
      }
    }
    return { name: inner.trim().toLowerCase(), op: null, value: null };
  }

  function parseCompound(sel) {
    var out = { tag: null, id: null, classes: [], attrs: [] };
    var i = 0, word = /[A-Za-z0-9_-]/;
    while (i < sel.length) {
      var ch = sel.charAt(i);
      if (ch === "*") { i++; continue; }
      if (ch === "#") {
        i++; var id = "";
        while (i < sel.length && word.test(sel.charAt(i))) id += sel.charAt(i++);
        if (id) out.id = id;
        continue;
      }
      if (ch === ".") {
        i++; var cl = "";
        while (i < sel.length && word.test(sel.charAt(i))) cl += sel.charAt(i++);
        if (cl) out.classes.push(cl);
        continue;
      }
      if (ch === "[") {
        var end = sel.indexOf("]", i);
        if (end < 0) break;
        out.attrs.push(parseAttr(sel.slice(i + 1, end)));
        i = end + 1;
        continue;
      }
      if (word.test(ch)) {
        var t = "";
        while (i < sel.length && word.test(sel.charAt(i))) t += sel.charAt(i++);
        out.tag = t.toLowerCase();
        continue;
      }
      i++;
    }
    return out;
  }

  function parseGroup(group) {
    var norm = group.replace(/\s*>\s*/g, " > ").trim();
    var toks = norm.split(/\s+/).filter(Boolean);
    var steps = [], combinator = "descendant";
    for (var i = 0; i < toks.length; i++) {
      if (toks[i] === ">") { combinator = "child"; continue; }
      steps.push({ sel: parseCompound(toks[i]), combinator: combinator });
      combinator = "descendant";
    }
    return steps;
  }

  function matchesSimple(node, s) {
    if (!isEl(node)) return false;
    if (s.tag && s.tag !== "*" && node.t.toLowerCase() !== s.tag) return false;
    if (s.id) {
      var nid = node.a ? node.a.id : undefined;
      if (nid !== s.id) return false;
    }
    if (s.classes.length) {
      var cls = classList(node);
      for (var i = 0; i < s.classes.length; i++) if (cls.indexOf(s.classes[i]) < 0) return false;
    }
    for (var j = 0; j < s.attrs.length; j++) {
      var a = s.attrs[j];
      var av = node.a ? node.a[a.name] : undefined;
      if (av == null) return false;
      av = String(av);
      if (a.op === null) continue;
      if (a.op === "=" && av !== a.value) return false;
      if (a.op === "*=" && av.indexOf(a.value) < 0) return false;
      if (a.op === "^=" && av.slice(0, a.value.length) !== a.value) return false;
      if (a.op === "$=" && av.slice(av.length - a.value.length) !== a.value) return false;
      if (a.op === "~=" && av.split(/\s+/).indexOf(a.value) < 0) return false;
    }
    return true;
  }

  function dedupe(arr) {
    var out = [];
    for (var i = 0; i < arr.length; i++) if (out.indexOf(arr[i]) < 0) out.push(arr[i]);
    return out;
  }

  function matchSteps(root, steps) {
    var current = [root];
    for (var s = 0; s < steps.length; s++) {
      var step = steps[s], next = [];
      for (var c = 0; c < current.length; c++) {
        var pool = step.combinator === "child" ? elementChildren(current[c]) : descendants(current[c], []);
        for (var p = 0; p < pool.length; p++) if (matchesSimple(pool[p], step.sel)) next.push(pool[p]);
      }
      current = dedupe(next);
      if (!current.length) break;
    }
    return current;
  }

  function runQuery(rootNode, selector, first) {
    var groups = String(selector).split(",");
    var results = [];
    for (var g = 0; g < groups.length; g++) {
      var group = groups[g].trim();
      if (!group) continue;
      var steps = parseGroup(group);
      if (!steps.length) continue;
      var matched = matchSteps(rootNode, steps);
      for (var m = 0; m < matched.length; m++) results.push(matched[m]);
      if (first && results.length) break;
    }
    results = dedupe(results);
    return first ? results.slice(0, 1) : results;
  }

  function HElement(node) { this._node = node; }
  HElement.prototype.text = function () {
    return collectText(this._node).replace(/\s+/g, " ").trim();
  };
  HElement.prototype.attr = function (name) {
    var v = this._node.a ? this._node.a[String(name)] : undefined;
    return v == null ? null : String(v);
  };
  HElement.prototype.getAttribute = HElement.prototype.attr;
  HElement.prototype.querySelector = function (sel) {
    var r = runQuery(this._node, sel, true);
    return r.length ? new HElement(r[0]) : null;
  };
  HElement.prototype.querySelectorAll = function (sel) {
    return runQuery(this._node, sel, false).map(function (n) { return new HElement(n); });
  };

  function HDocument(tree) {
    this._root = { t: "#document", a: {}, x: "", c: tree ? [tree] : [] };
  }
  HDocument.prototype.querySelector = function (sel) {
    var r = runQuery(this._root, sel, true);
    return r.length ? new HElement(r[0]) : null;
  };
  HDocument.prototype.querySelectorAll = function (sel) {
    return runQuery(this._root, sel, false).map(function (n) { return new HElement(n); });
  };

  return new HDocument(tree);
}
