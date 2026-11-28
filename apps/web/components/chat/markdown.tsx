"use client";

import * as React from "react";
import ReactMarkdown, { type Components } from "react-markdown";
import remarkGfm from "remark-gfm";
import { useTheme } from "next-themes";
import { Prism as SyntaxHighlighter } from "react-syntax-highlighter";
import { oneDark, oneLight } from "react-syntax-highlighter/dist/esm/styles/prism";

/*
 * Pretty-prints the LLM's final answer: tables, lists and links render as
 * markdown, fenced code blocks get language-aware syntax highlighting that
 * follows the active theme.
 */
export function Markdown({ content }: { content: string }) {
  const { resolvedTheme } = useTheme();
  const dark = resolvedTheme === "dark";

  const components = React.useMemo<Components>(
    () => ({
      a: ({ ...props }) => (
        <a
          {...props}
          target="_blank"
          rel="noreferrer"
          className="underline underline-offset-2 hover:text-primary"
        />
      ),
      p: ({ ...props }) => <p className="my-2 first:mt-0 last:mb-0" {...props} />,
      ul: ({ ...props }) => <ul className="my-2 list-disc pl-5" {...props} />,
      ol: ({ ...props }) => <ol className="my-2 list-decimal pl-5" {...props} />,
      li: ({ ...props }) => <li className="my-0.5" {...props} />,
      blockquote: ({ ...props }) => (
        <blockquote
          className="my-2 border-l-2 pl-3 text-muted-foreground"
          {...props}
        />
      ),
      table: ({ ...props }) => (
        <div className="my-2 overflow-x-auto">
          <table className="w-full border-collapse text-sm" {...props} />
        </div>
      ),
      th: ({ ...props }) => (
        <th className="border px-2 py-1 text-left font-medium" {...props} />
      ),
      td: ({ ...props }) => <td className="border px-2 py-1" {...props} />,
      code({ className, children, ...props }) {
        const match = /language-(\w+)/.exec(className ?? "");

        if (!match) {
          return (
            <code
              className="rounded bg-muted px-1 py-0.5 font-mono text-[0.85em]"
              {...props}
            >
              {children}
            </code>
          );
        }

        return (
          <SyntaxHighlighter
            language={match[1]}
            style={dark ? oneDark : oneLight}
            customStyle={{
              margin: "0.5rem 0",
              borderRadius: "0.5rem",
              fontSize: "0.8125rem",
            }}
            PreTag="div"
          >
            {String(children).replace(/\n$/, "")}
          </SyntaxHighlighter>
        );
      },
    }),
    [dark],
  );

  return (
    <div className="max-w-full text-sm leading-relaxed">
      <ReactMarkdown remarkPlugins={[remarkGfm]} components={components}>
        {content}
      </ReactMarkdown>
    </div>
  );
}
