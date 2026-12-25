// StudyData — investigator data view for one study (DASH-1/2/3 + export). Reads
// exactly this study's conversations from the Backend's store, shows summary
// aggregates and a per-conversation list, and downloads tidy/long CSV or JSON
// built from the same projection (src/tools/export).

import React, { useMemo } from 'react';
import { Box, Typography, Stack, Divider, Grid } from '../components/ui/layout';
import { Button } from '../components/ui/button';
import { Card } from '../components/ui/card';
import { Alert, AlertDescription } from '../components/ui/alert';
import { Badge } from '../components/ui/badge';
import { Table, TableHeader, TableBody, TableRow, TableHead, TableCell } from '../components/ui/table';
import { Spinner } from '../components/ui/spinner';
import {
  ArrowBack as ArrowBackIcon, Download as DownloadIcon, Refresh as RefreshIcon, Close,
} from '../components/ui/icons';
import { useNavigate } from '../router';
import useStudyData from './useStudyData';
import { liveRunsToAtif } from '../tools/liveAgent/toAtif';
import { buildStudyExport, recruitmentId, toTidyRows, summarizeRows, isObservation } from '../tools/export';

function download(filename, text, mime) {
  const blob = new Blob([text], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}

const slug = (s) => (s || 'study').toString().toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');

export default function StudyData({ studyId }) {
  const navigate = useNavigate();
  const onBack = () => navigate('/');
  const {
    study, conversations, sessions, configVersions, unlinked, loading, error, setError, reload,
    previewCount, includePreviews, setIncludePreviews,
  } = useStudyData(studyId);

  const rows = useMemo(() => toTidyRows(conversations, sessions), [conversations, sessions]);
  const atif = useMemo(() => liveRunsToAtif(conversations), [conversations]);
  const summary = useMemo(() => summarizeRows(rows), [rows]);

  const stamp = new Date().toISOString().slice(0, 10);
  const downloadSettings = () => {
    const versions = configVersions.map((v) => ({
      config_hash: v.configHash, saved_at: new Date(v.savedAt).toISOString(), settings: v.config,
    }));
    download(`${slug(study.title)}-settings-${stamp}.json`, JSON.stringify(versions, null, 2), 'application/json');
  };
  const doExport = (kind, { list = conversations, sessionList = sessions, name = slug(study.title) } = {}) => {
    const { csv, json } = buildStudyExport(list, sessionList);
    if (kind === 'csv') download(`${name}-${stamp}.csv`, csv, 'text/csv;charset=utf-8');
    else download(`${name}-${stamp}.json`, json, 'application/json');
  };

  return (
    <Box className="min-h-screen bg-background">
      <Box className="mx-auto max-w-[900px] px-6 py-8">
        <Stack direction="row" alignItems="center" justifyContent="space-between" flexWrap="wrap" className="mb-4 gap-2">
          <Button variant="ghost" onClick={onBack}><ArrowBackIcon />Back</Button>
          <Stack direction="row" spacing={1} flexWrap="wrap">
            <Button variant="outline" size="sm" onClick={() => navigate(`/studies/${studyId}/findings`)}>Findings</Button>
            <Button variant="ghost" size="sm" onClick={reload}><RefreshIcon />Refresh</Button>
            <Button size="sm" variant="ghost"
              onClick={downloadSettings} disabled={configVersions.length === 0}><DownloadIcon />Settings</Button>
            {atif && (
              <Button size="sm" variant="outline" title="What each live agent did, in the open ATIF format"
                onClick={() => download(`${slug(study.title)}-agent-runs-${stamp}.atif.jsonl`, atif, 'application/x-ndjson')}><DownloadIcon />Agent runs (ATIF)</Button>
            )}
            <Button size="sm" variant="outline"
              onClick={() => doExport('json')} disabled={rows.length === 0}><DownloadIcon />JSON</Button>
            <Button size="sm"
              onClick={() => doExport('csv')} disabled={rows.length === 0}><DownloadIcon />CSV</Button>
          </Stack>
        </Stack>

        <Typography variant="h5" className="mb-1 font-bold">{study.title}</Typography>
        <Typography variant="body2" color="text.secondary" className="mb-6">
          Collected data — the CSV/JSON has a row per participant session (recruitment ID, consent, progress), per conversation, per message and chat event, and per
          observation (reaction, highlight, questionnaire answer, or marked step of an agent&apos;s run), each carrying the study-condition provenance.
          The config hash on each row tells data collected under different versions of the study config apart;
          Settings downloads the exact settings behind each hash.
        </Typography>

        {error && (
          <Alert variant="destructive" className="mb-4">
            <div className="flex items-start justify-between gap-2">
              <AlertDescription>{error}</AlertDescription>
              <Button variant="ghost" size="icon" className="-mr-1 -mt-1 h-6 w-6 shrink-0" onClick={() => setError(null)}>
                <Close />
              </Button>
            </div>
          </Alert>
        )}

        {!loading && previewCount > 0 && (
          <label className="mb-4 flex items-center gap-2 text-sm text-muted-foreground">
            <input type="checkbox" checked={includePreviews} onChange={(e) => setIncludePreviews(e.target.checked)} />
            Include your own preview runs ({previewCount})
          </label>
        )}

        {!loading && unlinked.length > 0 && (
          <Alert variant="info" className="mb-4">
            <AlertDescription>
              This browser also holds {unlinked.length} older conversation{unlinked.length === 1 ? '' : 's'} saved
              before conversations recorded their study, so {unlinked.length === 1 ? "it isn't" : "they aren't"} included above.{' '}
              <button type="button" className="font-medium underline" onClick={() => doExport('json', { list: unlinked, sessionList: [], name: 'unlinked-conversations' })}>
                Download them (JSON)
              </button>
            </AlertDescription>
          </Alert>
        )}

        {loading ? (
          <Box className="flex justify-center py-12"><Spinner size={40} /></Box>
        ) : (
          <>
            <Grid container spacing={2} className="mb-6">
              {[
                // Every listed conversation, including ones with no observations yet.
                ['Conversations', conversations.length],
                ['Observations', summary.observationCount],
                ['Highlights', summary.highlightCount],
                ['Text answers', summary.textResponseCount],
                ...(study.config?.agent || summary.stepMarkCount > 0 ? [['Marked steps', summary.stepMarkCount]] : []),
              ].map(([label, n]) => (
                <Grid item xs={6} sm={3} key={label}>
                  <Card className="p-4 text-center">
                    <Typography variant="h4" className="font-bold">{n}</Typography>
                    <Typography variant="caption" color="text.secondary">{label}</Typography>
                  </Card>
                </Grid>
              ))}
            </Grid>

            {Object.keys(summary.reactionCounts).length > 0 && (
              <Card className="mb-6 p-4">
                <Typography variant="subtitle2" className="mb-2">Reactions</Typography>
                <Stack direction="row" spacing={1} flexWrap="wrap">
                  {Object.entries(summary.reactionCounts).flatMap(([kind, vals]) =>
                    Object.entries(vals).map(([v, n]) => (
                      <Badge key={`${kind}:${v}`} variant="secondary">{`${kind} · ${v}: ${n}`}</Badge>
                    ))
                  )}
                </Stack>
              </Card>
            )}

            {Object.keys(summary.likertByQuestion).length > 0 && (
              <Card className="mb-6 p-4">
                <Typography variant="subtitle2" className="mb-2">Questionnaire (Likert) distributions</Typography>
                {Object.entries(summary.likertByQuestion).map(([q, dist]) => (
                  <Box key={q} className="mb-2">
                    <Typography variant="body2" className="font-semibold">{q}</Typography>
                    <Stack direction="row" spacing={1} flexWrap="wrap">
                      {Object.entries(dist).map(([v, n]) => (
                        <Badge key={v} variant="outline">{`${v}: ${n}`}</Badge>
                      ))}
                    </Stack>
                  </Box>
                ))}
              </Card>
            )}

            {sessions.length > 0 && (
              <>
                <Typography variant="subtitle1" className="mb-2 font-semibold">Participants</Typography>
                <Card className="mb-6 overflow-x-auto">
                  <Table>
                    <TableHeader>
                      <TableRow>
                        <TableHead>Session</TableHead>
                        <TableHead>Recruitment ID</TableHead>
                        <TableHead>Consent</TableHead>
                        <TableHead className="text-right">Conversations</TableHead>
                        <TableHead>Status</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {sessions.map((s) => (
                        <TableRow key={s.id}>
                          <TableCell className="font-mono text-xs">{String(s.id).slice(0, 8)}</TableCell>
                          <TableCell>{recruitmentId(s.launchMetadata) || '—'}</TableCell>
                          <TableCell>{s.consentRecord ? new Date(s.consentRecord.timestamp).toLocaleString() : '—'}</TableCell>
                          <TableCell className="text-right">{`${s.completedConversations} of ${s.expectedConversations ?? '?'}`}</TableCell>
                          <TableCell><Badge variant="secondary">{s.status === 'complete' ? 'complete' : 'in progress'}</Badge></TableCell>
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                </Card>
              </>
            )}

            <Typography variant="subtitle1" className="mb-2 font-semibold">Conversations</Typography>
            {conversations.length === 0 ? (
              <Card className="border-dashed p-8 text-center">
                <Typography color="text.secondary">No conversations collected yet.</Typography>
              </Card>
            ) : (
              <Card className="overflow-hidden">
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>Conversation</TableHead>
                      <TableHead>Auditor</TableHead>
                      <TableHead>Condition</TableHead>
                      <TableHead className="text-right">Observations</TableHead>
                      <TableHead>State</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {conversations.map((c) => {
                      const obs = rows.filter((r) => r.conversation_id === c.id && isObservation(r)).length;
                      return (
                        <TableRow key={c.id}>
                          <TableCell className="font-mono text-xs">{String(c.id).slice(0, 8)}</TableCell>
                          <TableCell>{c.userID || c.userId || '—'}</TableCell>
                          <TableCell>{c.provenance?.controlMode || '—'}</TableCell>
                          <TableCell className="text-right">{obs}</TableCell>
                          <TableCell><Badge variant="secondary">{c.state || 'unknown'}</Badge></TableCell>
                        </TableRow>
                      );
                    })}
                  </TableBody>
                </Table>
                <Divider />
              </Card>
            )}
          </>
        )}
      </Box>
    </Box>
  );
}
