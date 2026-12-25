// StudyFindings — what a study's participants marked, for the investigator: which
// problems came up, where people agree about the message they all saw, and every
// other highlight beside its conversation. A study of agent runs shows its findings
// by step instead (AgentFindings). The counting rules are in tools/findings.

import React, { useMemo } from 'react';
import { Button } from '../../components/ui/button';
import { Card } from '../../components/ui/card';
import { Alert, AlertDescription } from '../../components/ui/alert';
import { Spinner } from '../../components/ui/spinner';
import { ArrowBack as ArrowBackIcon, Refresh as RefreshIcon } from '../../components/ui/icons';
import { Link, useNavigate } from '../../router';
import { withStudyConfigDefaults } from '../../tools/studyConfig';
import { buildFindings } from '../../tools/findings';
import { buildAgentFindings } from '../../tools/findings/agentRuns';
import { agentCheckOf } from '../../tools/agentRuns/answers';
import useStudyData from '../useStudyData';
import AgentFindings from './AgentFindings';
import LiveFindings from './LiveFindings';
import CategoryTable from './CategoryTable';
import OpeningAgreement from './OpeningAgreement';
import HighlightBrowser from './HighlightBrowser';

function Empty({ children }) {
  return <Card className="border-dashed p-8 text-center text-muted-foreground">{children}</Card>;
}

function agentHeadline({ people, peopleWhoMarked, runs, live }) {
  if (people === 0) return 'No findings yet';
  const participants = `${people} ${people === 1 ? 'participant' : 'participants'}`;
  // People who were shown only the final answer had no steps to mark.
  if (live.length === 0 && runs.every((r) => r.peopleWhoSawSteps === 0)) return `${participants} checked the agent’s final answer`;
  return `${peopleWhoMarked} of ${participants} marked something in ${live.length > 0 && runs.length === 0 ? 'their live run' : runs.length === 1 ? 'the agent’s run' : 'an agent’s run'}`;
}

export default function StudyFindings({ studyId }) {
  const navigate = useNavigate();
  const {
    study, conversations, configVersions, loading, error, reload, previewCount, includePreviews, setIncludePreviews,
  } = useStudyData(studyId);
  const highlighting = useMemo(() => withStudyConfigDefaults(study.config || {}).evaluation.spanHighlighting, [study.config]);
  const findings = useMemo(() => {
    // Highlighting can be turned on or off during a study; the saved copies of
    // its settings say which conversations had it.
    const without = new Set(configVersions
      .filter((v) => v.config?.evaluation?.spanHighlighting?.enabled === false).map((v) => v.configHash));
    return buildFindings(conversations, {
      categories: highlighting.categories,
      wasAsked: (c) => !agentCheckOf(c) && (!without.has(c.provenance?.configHash) || Boolean(c.audit?.highlights?.length)),
    });
  }, [conversations, configVersions, highlighting]);
  const { people, peopleWhoMarked, topCategory, openings } = findings;
  const agentFindings = useMemo(
    () => buildAgentFindings(conversations, { categories: study.config?.agent?.categories }),
    [conversations, study.config],
  );
  const hasAgentFindings = agentFindings.people > 0;
  const agentStudy = Boolean(study.config?.agent) || hasAgentFindings;
  // Chat findings too, if the study was about a chatbot before.
  const showChat = !agentStudy || people > 0;

  return (
    <main className="min-h-screen bg-background text-foreground">
      <div className="mx-auto flex max-w-[1280px] flex-col gap-6 px-4 py-8 sm:px-8">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <Button variant="ghost" onClick={() => navigate('/')}><ArrowBackIcon />Back</Button>
          <div className="flex gap-2">
            <Button variant="ghost" size="sm" onClick={reload}><RefreshIcon />Refresh</Button>
            <Button variant="outline" size="sm" onClick={() => navigate(`/studies/${studyId}/data`)}>Data and downloads</Button>
          </div>
        </div>

        {loading && <div className="flex justify-center py-12"><Spinner size={40} /></div>}
        {error && <Alert variant="destructive"><AlertDescription>{error}</AlertDescription></Alert>}

        {!loading && !error && (
          <>
            <header className="flex flex-col gap-1">
              <p className="text-sm text-muted-foreground">{study.title}</p>
              <h1 className="text-balance text-2xl font-bold leading-tight tracking-tight sm:text-[1.75rem]">
                {agentStudy ? agentHeadline(agentFindings) : people === 0 ? 'No findings yet' : `${peopleWhoMarked} of ${people} ${people === 1 ? 'participant' : 'participants'} marked a problem`}
              </h1>
              {!agentStudy && topCategory && (
                <p className="text-muted-foreground">
                  “{topCategory.name}” came up most: {topCategory.people} {topCategory.people === 1 ? 'person' : 'people'} chose it at least once.
                </p>
              )}
              {previewCount > 0 && (
                <label className="mt-2 flex items-center gap-2 text-sm text-muted-foreground">
                  <input type="checkbox" checked={includePreviews} onChange={(e) => setIncludePreviews(e.target.checked)} />
                  Include your own preview runs ({previewCount})
                </label>
              )}
            </header>

            {agentFindings.runs.length > 0 && <AgentFindings findings={agentFindings} />}
            {agentFindings.live.map((l) => <LiveFindings key={l.task} data={l} />)}
            {agentStudy && !hasAgentFindings && <Empty>Findings appear here once a participant finishes checking a run.</Empty>}

            {showChat && people === 0 && (
              <Empty>
                {highlighting.enabled
                  ? 'Highlights appear here once a participant finishes a conversation.'
                  : 'This study doesn’t ask participants to highlight. Their other answers are on the data page.'}
              </Empty>
            )}
            {people > 0 && findings.highlights === 0 && <Empty>Nobody who finished highlighted anything.</Empty>}

            {findings.highlights > 0 && (
              <>
                <div className="flex flex-col items-start gap-6 lg:flex-row">
                  <CategoryTable
                    className="w-full lg:w-[44%]"
                    findings={findings}
                    editLink={(
                      <Link to={`/studies/${studyId}/audit`} className="font-medium underline underline-offset-2">
                        Change the categories
                      </Link>
                    )}
                  />
                  <div className="flex w-full min-w-0 flex-1 flex-col gap-6">
                    {openings.length === 0 && (
                      <Card className="p-6">
                        <h2 className="text-lg font-semibold">Where people agree and disagree</h2>
                        <p className="mt-1 text-sm text-muted-foreground">
                          This can’t be shown for this study, because each participant had a different conversation. A study
                          that starts with a fixed chatbot message gives everyone the same words to judge.
                        </p>
                      </Card>
                    )}
                    {openings.map((opening, i) => (
                      <OpeningAgreement key={opening.text} opening={opening} version={openings.length > 1 ? i + 1 : null} />
                    ))}
                  </div>
                </div>
                {findings.own.length > 0 && <HighlightBrowser findings={findings} />}
              </>
            )}
          </>
        )}
      </div>
    </main>
  );
}
