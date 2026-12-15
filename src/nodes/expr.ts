/**
 * Safe expression language for generator graphs (parameter rules and node inputs written as "=expr").
 *
 *   numbers 1.5 .4 2e3, strings 'gable', true false, pi
 *   parameter names (floors, wheelR), + - * / % ^, comparisons < <= > >= == !=, && || !, cond ? a : b
 *   min max clamp floor ceil round abs sqrt sin cos tan atan2 lerp pow sign, rand(k) (seeded by the graph seed)
 *
 * No property access, no assignment and no host functions: an expression can only read the scope it is given.
 * Compiled closures are cached per source string.
 */
import { FormaError } from "../core/errors"

export type ExprValue = number | string | boolean
export type Scope = Record<string, ExprValue>
type Fn = (s: Scope) => ExprValue

const FUNCS: Record<string, { n: [number, number]; f: (...a: number[]) => number }> = {
    min: { n: [1, 8], f: (...a) => Math.min(...a) },
    max: { n: [1, 8], f: (...a) => Math.max(...a) },
    clamp: { n: [3, 3], f: (v, lo, hi) => Math.max(lo, Math.min(hi, v)) },
    floor: { n: [1, 1], f: Math.floor },
    ceil: { n: [1, 1], f: Math.ceil },
    round: { n: [1, 1], f: Math.round },
    abs: { n: [1, 1], f: Math.abs },
    sqrt: { n: [1, 1], f: (v) => Math.sqrt(Math.max(0, v)) },
    sin: { n: [1, 1], f: Math.sin },
    cos: { n: [1, 1], f: Math.cos },
    tan: { n: [1, 1], f: Math.tan },
    atan2: { n: [2, 2], f: Math.atan2 },
    lerp: { n: [3, 3], f: (a, b, t) => a + (b - a) * t },
    pow: { n: [2, 2], f: Math.pow },
    sign: { n: [1, 1], f: Math.sign },
}
/** Deterministic hash of the graph seed and a key, in [0, 1). */
export function hash01(seed: number, key: number) {
    let h = Math.imul((seed | 0) ^ 0x9e3779b9, 0x85ebca6b) ^ Math.imul((key * 1000) | 0, 0xc2b2ae35)
    h ^= h >>> 15
    h = Math.imul(h, 0x2c1b3c6d)
    h ^= h >>> 12
    h = Math.imul(h, 0x297a2d39)
    h ^= h >>> 15
    return (h >>> 0) / 4294967296
}

type Tok = { t: "num" | "str" | "id" | "op"; v: string; at: number }
function tokenize(src: string): Tok[] {
    const out: Tok[] = []
    let i = 0
    while (i < src.length) {
        const c = src[i]
        if (/\s/.test(c)) {
            i++
            continue
        }
        const num = /^(\d+\.?\d*|\.\d+)(e[+-]?\d+)?/i.exec(src.slice(i))
        if (num) {
            out.push({ t: "num", v: num[0], at: i })
            i += num[0].length
            continue
        }
        const id = /^[A-Za-z_][A-Za-z0-9_]*/.exec(src.slice(i))
        if (id) {
            out.push({ t: "id", v: id[0], at: i })
            i += id[0].length
            continue
        }
        if (c === "'" || c === '"') {
            const end = src.indexOf(c, i + 1)
            if (end < 0) throw new FormaError("INVALID", "Unclosed string in expression: " + src)
            out.push({ t: "str", v: src.slice(i + 1, end), at: i })
            i = end + 1
            continue
        }
        const two = src.slice(i, i + 2)
        if (["<=", ">=", "==", "!=", "&&", "||"].includes(two)) {
            out.push({ t: "op", v: two, at: i })
            i += 2
            continue
        }
        if ("+-*/%^()<>!?:,".includes(c)) {
            out.push({ t: "op", v: c, at: i })
            i++
            continue
        }
        throw new FormaError("INVALID", `Unexpected "${c}" in expression: ${src}`)
    }
    return out
}

const num = (v: ExprValue) => (typeof v === "number" ? v : typeof v === "boolean" ? (v ? 1 : 0) : Number.NaN)
const truthy = (v: ExprValue) => (typeof v === "string" ? v.length > 0 : !!v)

function parse(src: string): Fn {
    const toks = tokenize(src)
    let k = 0
    const peek = () => toks[k]
    const is = (v: string) => toks[k]?.t === "op" && toks[k].v === v
    const expect = (v: string) => {
        if (!is(v)) throw new FormaError("INVALID", `Expected "${v}" in expression: ${src}`)
        k++
    }
    function ternary(): Fn {
        const c = or()
        if (!is("?")) return c
        k++
        const a = ternary()
        expect(":")
        const b = ternary()
        return (s) => (truthy(c(s)) ? a(s) : b(s))
    }
    function or(): Fn {
        let l = and()
        while (is("||")) {
            k++
            const a = l,
                b = and()
            l = (s) => truthy(a(s)) || truthy(b(s))
        }
        return l
    }
    function and(): Fn {
        let l = cmp()
        while (is("&&")) {
            k++
            const a = l,
                b = cmp()
            l = (s) => truthy(a(s)) && truthy(b(s))
        }
        return l
    }
    function cmp(): Fn {
        const l = add()
        const t = peek()
        if (t?.t === "op" && ["<", "<=", ">", ">=", "==", "!="].includes(t.v)) {
            k++
            const r = add()
            switch (t.v) {
                case "<":
                    return (s) => num(l(s)) < num(r(s))
                case "<=":
                    return (s) => num(l(s)) <= num(r(s))
                case ">":
                    return (s) => num(l(s)) > num(r(s))
                case ">=":
                    return (s) => num(l(s)) >= num(r(s))
                case "==":
                    return (s) => l(s) === r(s) || (typeof l(s) !== "string" && num(l(s)) === num(r(s)))
                default:
                    return (s) => !(l(s) === r(s) || (typeof l(s) !== "string" && num(l(s)) === num(r(s))))
            }
        }
        return l
    }
    function add(): Fn {
        let l = mul()
        while (is("+") || is("-")) {
            const op = toks[k++].v,
                a = l,
                b = mul()
            l = op === "+" ? (s) => num(a(s)) + num(b(s)) : (s) => num(a(s)) - num(b(s))
        }
        return l
    }
    function mul(): Fn {
        let l = unary()
        while (is("*") || is("/") || is("%")) {
            const op = toks[k++].v,
                a = l,
                b = unary()
            l = op === "*" ? (s) => num(a(s)) * num(b(s)) : op === "/" ? (s) => num(a(s)) / num(b(s)) : (s) => num(a(s)) % num(b(s))
        }
        return l
    }
    function unary(): Fn {
        if (is("-")) {
            k++
            const a = unary()
            return (s) => -num(a(s))
        }
        if (is("+")) {
            k++
            return unary()
        }
        if (is("!")) {
            k++
            const a = unary()
            return (s) => !truthy(a(s))
        }
        return pow()
    }
    function pow(): Fn {
        const base = atom()
        if (!is("^")) return base
        k++
        const e = unary()
        return (s) => Math.pow(num(base(s)), num(e(s)))
    }
    function atom(): Fn {
        const t = toks[k++]
        if (!t) throw new FormaError("INVALID", "Incomplete expression: " + src)
        if (t.t === "num") {
            const v = Number(t.v)
            return () => v
        }
        if (t.t === "str") return () => t.v
        if (t.t === "op" && t.v === "(") {
            const e = ternary()
            expect(")")
            return e
        }
        if (t.t === "id") {
            if (is("(")) {
                k++
                const args: Fn[] = []
                if (!is(")"))
                    do args.push(ternary())
                    while (is(",") && ++k)
                expect(")")
                if (t.v === "rand") {
                    if (args.length !== 1) throw new FormaError("INVALID", "rand(k) takes one key")
                    return (s) => hash01(num(s.seed ?? 0), num(args[0](s)))
                }
                const f = FUNCS[t.v]
                if (!f) throw new FormaError("INVALID", `Unknown function ${t.v}() in expression: ${src}`)
                if (args.length < f.n[0] || args.length > f.n[1]) throw new FormaError("INVALID", `${t.v}() takes ${f.n[0]}-${f.n[1]} arguments`)
                return (s) => f.f(...args.map((a) => num(a(s))))
            }
            if (t.v === "true") return () => true
            if (t.v === "false") return () => false
            if (t.v === "pi") return () => Math.PI
            const name = t.v
            return (s) => {
                if (!Object.hasOwn(s, name)) throw new FormaError("INVALID", `Unknown name "${name}" in expression: ${src}`)
                return s[name]
            }
        }
        throw new FormaError("INVALID", `Unexpected "${t.v}" in expression: ${src}`)
    }
    const fn = ternary()
    if (k < toks.length) throw new FormaError("INVALID", `Unexpected "${toks[k].v}" in expression: ${src}`)
    return fn
}

const cache = new Map<string, Fn>()
export function compile(src: string): Fn {
    let f = cache.get(src)
    if (!f) {
        if (src.length > 400) throw new FormaError("INVALID", "Expression too long (max 400 characters)")
        f = parse(src)
        if (cache.size > 2000) cache.clear()
        cache.set(src, f)
    }
    return f
}
export function evaluate(src: string, scope: Scope): ExprValue {
    return compile(src)(scope)
}
/** Names an expression reads (without functions and constants); used to validate graphs before running them. */
export function references(src: string): string[] {
    const out = new Set<string>()
    const toks = tokenize(src)
    toks.forEach((t, i) => {
        if (t.t !== "id" || ["true", "false", "pi"].includes(t.v)) return
        if (toks[i + 1]?.t === "op" && toks[i + 1].v === "(") return
        out.add(t.v)
    })
    return [...out]
}
