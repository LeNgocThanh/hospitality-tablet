import React from 'react';
import { BookOpen, Search } from 'lucide-react';
import { Card, Input, Button, Badge } from '@hospitality/ui';
import { type InternalRagQueryResponse } from '../api/client';
import { TEXT } from '../lib/constants';

interface InternalKnowledgeCardProps {
  query: string;
  result: InternalRagQueryResponse | null;
  loading: boolean;
  onQueryChange: (value: string) => void;
  onSubmit: (event?: React.FormEvent) => void;
}

export function InternalKnowledgeCard({
  query,
  result,
  loading,
  onQueryChange,
  onSubmit,
}: InternalKnowledgeCardProps) {
  return (
    <Card className="premium-card glass-panel p-6 shadow-xl">
      {/* Header */}
      <div className="mb-5 flex items-start gap-4">
        <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl bg-gradient-to-br from-violet-500 to-fuchsia-600 text-white shadow-md shadow-violet-500/25">
          <BookOpen className="h-6 w-6 animate-pulse" />
        </div>
        <div>
          <h2 className="text-lg font-black tracking-tight text-slate-900">{TEXT.staffWiki}</h2>
          <p className="text-sm font-medium text-slate-500">{TEXT.staffWikiHint}</p>
          <div className="mt-1.5 flex flex-wrap gap-2">
            <span className="inline-flex items-center rounded-full bg-violet-50 px-2.5 py-0.5 text-xs font-bold text-violet-700">
              {TEXT.staffWikiScope}
            </span>
          </div>
        </div>
      </div>

      {/* Query input form */}
      <form className="grid gap-3 md:grid-cols-[1fr_auto]" onSubmit={onSubmit}>
        <div className="relative flex-1">
          <span className="absolute inset-y-0 left-0 flex items-center pl-3 text-slate-400">
            <Search className="h-4.5 w-4.5" />
          </span>
          <Input
            value={query}
            onChange={event => onQueryChange(event.target.value)}
            placeholder={TEXT.internalQuestion}
            className="w-full border-slate-200 bg-slate-50/50 pl-10 text-slate-900 placeholder-slate-400 focus:bg-white focus:ring-violet-500/20"
          />
        </div>
        <Button
          type="submit"
          loading={loading}
          className="cursor-pointer rounded-xl bg-violet-600 px-6 font-bold text-white hover:bg-violet-700 shadow-md shadow-violet-600/10"
        >
          <Search className="mr-1.5 h-4 w-4" /> {TEXT.askInternal}
        </Button>
      </form>

      {/* RAG Query Result */}
      {result && (
        <div className="mt-6 space-y-4 border-t border-slate-100/80 pt-5">
          {result.chunks.length === 0 ? (
            <p className="rounded-xl border border-slate-105 bg-slate-50/50 p-4 text-sm font-semibold text-slate-500">
              {TEXT.internalNoData}
            </p>
          ) : (
            <div className="space-y-4">
              {result.answer && (
                <div className="rounded-2xl border border-violet-100 bg-violet-50/50 p-5 shadow-sm">
                  <div className="mb-3 flex flex-wrap items-center gap-2.5">
                    <Badge tone="violet" className="font-extrabold uppercase tracking-wide">
                      {TEXT.internalAnswer}
                    </Badge>
                    {result.provider && (
                      <span className="text-[10px] font-bold uppercase tracking-wider text-violet-400">
                        Powered by {result.provider}
                      </span>
                    )}
                  </div>
                  <p className="whitespace-pre-wrap text-sm leading-relaxed text-slate-800 font-medium">
                    {result.answer}
                  </p>
                </div>
              )}

              {/* Evidence chunks */}
              <div className="space-y-3">
                <p className="text-[10px] font-black uppercase tracking-wider text-slate-400">
                  {TEXT.internalEvidence}
                </p>
                <div className="grid gap-3 sm:grid-cols-2">
                  {result.chunks.map((chunk, index) => {
                    const relatedPeople = chunk.relatedPeople?.length ? chunk.relatedPeople : extractRelatedPeople(chunk.content);
                    return (
                      <div
                        key={`${chunk.documentId ?? 'doc'}-${index}`}
                        className="rounded-xl border border-slate-100 bg-white p-4.5 shadow-sm hover:shadow transition duration-200"
                      >
                        <div className="mb-2.5 flex flex-wrap items-center justify-between gap-2">
                          <Badge tone="violet" className="text-[10px] font-bold">
                            {chunk.category ?? 'general'}
                          </Badge>
                          <span className="text-[10px] font-bold text-slate-400">
                            ID: {chunk.documentId || TEXT.dash}
                          </span>
                        </div>
                        <p className="whitespace-pre-wrap text-xs leading-relaxed text-slate-650">
                          {chunk.content}
                        </p>
                        {relatedPeople.length > 0 && (
                          <div className="mt-3 rounded-lg border border-amber-100 bg-amber-50/70 p-3">
                            <p className="mb-1 text-[10px] font-black uppercase tracking-wider text-amber-700">
                              Người liên quan
                            </p>
                            <ul className="space-y-1 text-[11px] font-semibold leading-relaxed text-amber-900">
                              {relatedPeople.map(line => <li key={line}>- {line}</li>)}
                            </ul>
                          </div>
                        )}
                        {chunk.score !== undefined && (
                          <div className="mt-3 flex justify-end">
                            <span className="text-[9px] font-bold text-slate-400">
                              Relevance: {chunk.score.toFixed(3)}
                            </span>
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              </div>
            </div>
          )}
        </div>
      )}
    </Card>
  );
}

function extractRelatedPeople(content: string): string[] {
  const lines: string[] = [];
  const addLine = (line: string) => {
    const cleaned = line.replace(/^[-•]\s*/, '').trim();
    if (!cleaned || cleaned.endsWith(': —') || cleaned.includes(': —')) return;
    if (!lines.includes(cleaned)) lines.push(cleaned);
  };
  const author = content.match(/^Người biên soạn:\s*(.+)$/m)?.[1]?.trim();
  const reviewer = content.match(/^Người review:\s*(.+)$/m)?.[1]?.trim();
  if (author && author !== '—') addLine(`Người biên soạn: ${author}`);
  if (reviewer && reviewer !== '—') addLine(`Người review: ${reviewer}`);
  const section = content.match(/(?:^|\n)## Người liên quan\s*\n([\s\S]*?)(?=\n## |\s*$)/);
  section?.[1]
    ?.split(/\r?\n/)
    .map(line => line.trim())
    .filter(Boolean)
    .forEach(addLine);
  return lines;
}
