// The editor's last section, Review & share (/studies/:id/share): the whole
// study on one page, then trying it, opening or closing it, and inviting
// auditors with an access code.

import React, { useMemo, useState } from 'react';
import { Box, Typography, Stack } from '../../components/ui/layout';
import { Button } from '../../components/ui/button';
import { Badge } from '../../components/ui/badge';
import { ContentCopy as ContentCopyIcon, PlayArrow as PlayArrowIcon } from '../../components/ui/icons';
import { useFeature0 } from '../Feature0Context';
import { useHref } from '../../router';
import { FieldGroup } from './StudyConfigSections';
import { summarizeStudy } from './sections';

function StudySummary({ draft, issues, onGo }) {
  const summary = useMemo(() => summarizeStudy(draft), [draft]);
  return (
    <div className="divide-y rounded-md border">
      {summary.map((block) => {
        const problems = issues[block.section] || [];
        return (
          <div key={block.section} className="flex flex-col gap-2 px-3 py-2.5 sm:flex-row sm:items-start" data-summary={block.section}>
            <div className="flex items-center gap-2 sm:w-40 sm:shrink-0">
              <h4 className="text-sm font-semibold">{block.label}</h4>
              {problems.length > 0 && <Badge variant="warning" aria-label={`${problems.length} issue${problems.length === 1 ? '' : 's'}`}>{problems.length}</Badge>}
            </div>
            <div className="min-w-0 grow">
              <dl className="grid grid-cols-[minmax(6.5rem,auto)_1fr] gap-x-3 gap-y-0.5 text-sm sm:grid-cols-[11.5rem_1fr]">
                {block.rows.map(([label, value]) => (
                  <React.Fragment key={label}>
                    <dt className="text-muted-foreground">{label}</dt>
                    <dd className="min-w-0 break-words">{value}</dd>
                  </React.Fragment>
                ))}
              </dl>
              {problems.length > 0 && (
                <ul className="mt-1.5 list-disc pl-5 text-sm text-warning">
                  {problems.map((m) => <li key={m}>{m}</li>)}
                </ul>
              )}
            </div>
            <Button variant="ghost" size="sm" className="h-7 self-start px-2" onClick={() => onGo(block.section)} aria-label={`Edit ${block.label}`}>
              Edit
            </Button>
          </div>
        );
      })}
    </div>
  );
}

export default function ReviewShareSection({
  study, draft, issues, issueCount, dirty, onGo, onSetStatus, onPreview, onError, notify,
}) {
  const { studies, user } = useFeature0();
  const href = useHref();
  const [code, setCode] = useState(null);
  const status = study.status || 'draft';
  const readyToOpen = issueCount === 0 && !dirty;
  const joinLink = code ? `${window.location.origin}${href(`/join?code=${encodeURIComponent(code)}`)}` : null;

  const generateCode = async () => {
    onError(null);
    try { setCode((await studies.createAccessCode(study.id, user.id, {})).code); } catch (err) { onError(err.message); }
  };
  const copy = async (text) => {
    try { await navigator.clipboard.writeText(text); notify('Copied'); } catch (_) { /* clipboard blocked */ }
  };

  return (
    <>
      <FieldGroup
        title="Summary"
        description={issueCount > 0
          ? `Fix the ${issueCount} issue${issueCount === 1 ? '' : 's'} below before opening the study.`
          : 'Everything auditors will meet, section by section.'}
      >
        <StudySummary draft={draft} issues={issues} onGo={onGo} />
      </FieldGroup>

      <FieldGroup title="Try it yourself" description="Run the study as an auditor would. Preview conversations are kept with your account, not with auditors' data.">
        <Box>
          <Button variant="outline" onClick={onPreview} disabled={dirty}><PlayArrowIcon />Preview as auditor</Button>
          {dirty && <Typography variant="caption" color="text.secondary" className="ml-3">Save your changes first.</Typography>}
        </Box>
      </FieldGroup>

      <FieldGroup title="Status" description="Auditors can join only while the study is open.">
        <Stack direction="row" spacing={2} alignItems="center" flexWrap="wrap">
          {status !== 'open' ? (
            <Button size="sm" disabled={!readyToOpen} onClick={() => onSetStatus('open')}>Open study</Button>
          ) : (
            <Button variant="outline" size="sm" className="border-warning text-warning hover:bg-warning/10" onClick={() => onSetStatus('closed')}>Close study</Button>
          )}
          {status !== 'open' && !readyToOpen && (
            <Typography variant="body2" color="text.secondary">
              {dirty ? 'Save your changes first.' : `Fix the ${issueCount} issue${issueCount === 1 ? '' : 's'} in the summary first.`}
            </Typography>
          )}
        </Stack>
      </FieldGroup>

      <FieldGroup title="Invite auditors" description="Each auditor enters the code on the home page, or opens the join link.">
        <Box><Button variant="outline" onClick={generateCode}>Generate access code</Button></Box>
        {code && (
          <Stack spacing={1}>
            <Stack direction="row" spacing={1} alignItems="center">
              <Typography variant="h6" className="font-mono tracking-[2px]">{code}</Typography>
              <Button variant="ghost" size="icon" className="h-8 w-8" onClick={() => copy(code)} aria-label="Copy code"><ContentCopyIcon size={18} /></Button>
            </Stack>
            <Stack direction="row" spacing={1} alignItems="center">
              <code className="truncate rounded bg-muted px-2 py-1 text-xs">{joinLink}</code>
              <Button variant="ghost" size="sm" onClick={() => copy(joinLink)}>Copy link</Button>
            </Stack>
          </Stack>
        )}
      </FieldGroup>
    </>
  );
}
