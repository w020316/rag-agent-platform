"use client";

import { useEffect, useState } from "react";
import { useWorkspaceStore } from "../stores/useWorkspaceStore";
import { ZH_EN } from "../lib/i18n-text";

/**
 * 全站业务文案英文渲染（缺失功能 #3）：语言切换为英文时，对已渲染 DOM 的
 * 文本节点与 placeholder/title/aria-label 属性做「最长匹配子串替换」。
 * - 字典未收录的文案保持中文（渐进补齐，无裸 key、无缺译白屏）
 * - 跳过 code/pre/textarea/脚本类内容与 data-no-i18n 子树（聊天消息、
 *   用户内容、代码示例等不做翻译，避免污染用户数据与模型输出）
 * - MutationObserver 监听新增节点（SSE 流式输出、列表刷新等），防抖 150ms
 */

const SKIP_TAGS = new Set(["SCRIPT", "STYLE", "CODE", "PRE", "TEXTAREA", "KBD"]);
const zhCharRe = /[\u4e00-\u9fff]/;
const ATTRS = ["placeholder", "title", "aria-label"] as const;

/** 记录原始中文文案，切回中文时还原（否则 DOM 只能刷新后才恢复） */
const textOriginals = new WeakMap<Text, string>();
const attrOriginals = new WeakMap<Element, Record<string, string>>();

/**
 * 仅做「整段精确匹配」：避免子串替换污染动态数据（文件名、数字、模型输出等）。
 * 允许前后空白保留，并支持少量带数字的固定句式。
 */
const EXACT_PATTERNS: Array<[RegExp, string]> = [
  [/^成员（(\d+)）$/, "Members ($1)"],
  [/^有效邀请（(\d+)）$/, "Active invites ($1)"],
  [/^共 (\d+) 条消息$/, "$1 messages"],
  [/^第 (\d+) \/ (\d+) 页 · 共 (\d+) 人$/, "Page $1 / $2 · $3 people"],
  [/^([\d.]+) 秒$/, "$1 s"],
  [/^(\d+) 个分片$/, "$1 chunks"],
  [/^(\d+) 份文档$/, "$1 documents"],
  [/^(\d+) 个文件$/, "$1 files"],
];

function replaceZh(value: string): string {
  if (!zhCharRe.test(value)) return value;
  const leadMatch = value.match(/^\s*/);
  const trailMatch = value.match(/\s*$/);
  const lead = leadMatch ? leadMatch[0] : "";
  const trail = trailMatch ? trailMatch[0] : "";
  const core = value.slice(lead.length, value.length - trail.length);
  if (!core) return value;
  const exact = ZH_EN[core];
  if (exact !== undefined) return `${lead}${exact}${trail}`;
  for (const [pattern, replacement] of EXACT_PATTERNS) {
    if (pattern.test(core)) return `${lead}${core.replace(pattern, replacement)}${trail}`;
  }
  return value;
}

function translateElementAttributes(el: Element) {
  for (const attr of ATTRS) {
    const v = el.getAttribute(attr);
    if (v && zhCharRe.test(v)) {
      let record = attrOriginals.get(el);
      if (!record) {
        record = {};
        attrOriginals.set(el, record);
      }
      if (record[attr] === undefined || (record[attr] !== v && zhCharRe.test(v))) {
        record[attr] = v;
      }
      const translated = replaceZh(v);
      if (translated !== v) el.setAttribute(attr, translated);
    }
  }
}

function shouldSkip(el: Element | null): boolean {
  let cur: Element | null = el;
  while (cur) {
    if (cur.hasAttribute("data-no-i18n")) return true;
    if (SKIP_TAGS.has(cur.tagName)) return true;
    cur = cur.parentElement;
  }
  return false;
}

function walkText(root: Node) {
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  const toTranslate: Text[] = [];
  let node = walker.nextNode();
  while (node) {
    const value = node.nodeValue ?? "";
    if (zhCharRe.test(value)) toTranslate.push(node as Text);
    node = walker.nextNode();
  }
  for (const textNode of toTranslate) {
    const parent = textNode.parentElement;
    if (!parent || shouldSkip(parent)) continue;
    const current = textNode.nodeValue ?? "";
    // 记录/更新原始中文（React 重新渲染写入新中文时同步更新，避免还原成旧文案）
    if (!textOriginals.has(textNode) || (textOriginals.get(textNode) !== current && zhCharRe.test(current))) {
      textOriginals.set(textNode, current);
    }
    const translated = replaceZh(current);
    if (translated !== textNode.nodeValue) {
      textNode.nodeValue = translated;
    }
  }
}

/** 切回中文：把翻译过的文本节点与属性还原为原始中文 */
function restoreOriginals(root: Node) {
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  let node = walker.nextNode();
  while (node) {
    const text = node as Text;
    const original = textOriginals.get(text);
    if (original !== undefined && text.nodeValue !== original) {
      text.nodeValue = original;
    }
    node = walker.nextNode();
  }
  if (root instanceof Element) {
    const els: Element[] = [root, ...Array.from(root.querySelectorAll("*"))];
    for (const el of els) {
      const record = attrOriginals.get(el);
      if (!record) continue;
      for (const attr of ATTRS) {
        if (record[attr] !== undefined) el.setAttribute(attr, record[attr]);
      }
    }
  }
}

function translateAttributes(root: Node) {
  if (!(root instanceof Element)) return;
  const els: Element[] = [root, ...Array.from(root.querySelectorAll("*"))];
  for (const el of els) {
    if (shouldSkip(el)) continue;
    translateElementAttributes(el);
  }
}

export function AutoTranslate() {
  const storeLanguage = useWorkspaceStore((s) => s.language);
  // 工作台之外的页面（如帮助页）不会执行 store 的语言水合，这里直接兜底读 localStorage
  const [language, setLanguage] = useState(storeLanguage);

  useEffect(() => {
    const stored = typeof window !== "undefined" ? localStorage.getItem("nexusrag_lang") : null;
    setLanguage(stored === "en" ? "en" : storeLanguage);
  }, [storeLanguage]);

  useEffect(() => {
    if (typeof window === "undefined") return;
    if (language !== "en") {
      // 切回中文：还原被替换的 DOM 文案，无需刷新页面
      restoreOriginals(document.body);
      document.documentElement.removeAttribute("data-lang");
      return;
    }

    // 首次全量翻译
    walkText(document.body);
    translateAttributes(document.body);

    // 标记为英文态，供个别组件感知（如需在 SSR 前隐藏闪变可扩展）
    document.documentElement.setAttribute("data-lang", "en");

    let timer: number | null = null;
    const pending = new Set<Node>();

    const flush = () => {
      timer = null;
      for (const node of pending) {
        if (node.nodeType === Node.TEXT_NODE) {
          const parent = (node as Text).parentElement;
          if (parent && !shouldSkip(parent)) {
            const text = node as Text;
            const current = text.nodeValue ?? "";
            if (
              !textOriginals.has(text) ||
              (textOriginals.get(text) !== current && zhCharRe.test(current))
            ) {
              textOriginals.set(text, current);
            }
            const translated = replaceZh(current);
            if (translated !== current) text.nodeValue = translated;
          }
          continue;
        }
        if (!(node instanceof Element)) continue;
        if (shouldSkip(node)) continue;
        walkText(node);
        translateAttributes(node);
      }
      pending.clear();
    };

    const observer = new MutationObserver((mutations) => {
      for (const m of mutations) {
        if (m.type === "characterData" && m.target) {
          pending.add(m.target);
          continue;
        }
        for (const n of m.addedNodes) pending.add(n);
        if (m.type === "attributes") pending.add(m.target);
      }
      if (timer === null) {
        timer = window.setTimeout(flush, 150);
      }
    });

    observer.observe(document.body, {
      childList: true,
      subtree: true,
      characterData: true,
      attributes: true,
      attributeFilter: ["placeholder", "title", "aria-label"],
    });

    return () => {
      observer.disconnect();
      if (timer !== null) window.clearTimeout(timer);
      document.documentElement.removeAttribute("data-lang");
    };
  }, [language]);

  return null;
}
