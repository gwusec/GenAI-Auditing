// ServerPicker — choose one of the model servers the relay allows.
//
// The relay only calls Ollama / vLLM servers its operator listed (OLLAMA_URLS /
// VLLM_URLS on the relay; see server/config.js), so the study editor offers that
// list instead of a free-text address. A study saved with an address that is no
// longer allowed is flagged so the investigator can pick a valid one.

import { Label } from '../components/ui/label';
import { Alert } from '../components/ui/alert';
import { Spinner } from '../components/ui/spinner';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '../components/ui/select';

const norm = (u) => String(u || '').trim().replace(/\/+$/, '');

export default function ServerPicker({ id, label, kind, envVar, value, servers, loading, error, onChange, help, adornment }) {
  const allowed = servers || [];
  const current = norm(value);
  const isAllowed = allowed.includes(current);

  return (
    <div>
      <Label htmlFor={id}>{label}</Label>
      <div className="mt-1.5 flex items-center gap-1">
        {loading ? (
          <span className="flex items-center gap-2 text-sm text-muted-foreground"><Spinner size={16} />Loading the relay&apos;s servers…</span>
        ) : allowed.length > 0 ? (
          <Select value={isAllowed ? current : ''} onValueChange={onChange}>
            <SelectTrigger id={id} className="flex-1"><SelectValue placeholder={`Choose a ${kind} server`} /></SelectTrigger>
            <SelectContent>
              {allowed.map((u) => <SelectItem key={u} value={u}>{u}</SelectItem>)}
            </SelectContent>
          </Select>
        ) : null}
        {adornment}
      </div>
      {!loading && !error && allowed.length === 0 && (
        <Alert variant="warning" className="mt-2">
          No {kind} server is configured on this deployment&apos;s relay. Ask whoever runs LayAudit to list one in{' '}
          <code>{envVar}</code>.
        </Alert>
      )}
      {!loading && current && !isAllowed && allowed.length > 0 && (
        <Alert variant="warning" className="mt-2">
          This study is set to <code>{current}</code>, which the relay doesn&apos;t allow. Pick one of the servers above.
        </Alert>
      )}
      {error && (
        <Alert variant="warning" className="mt-2">Couldn&apos;t load the relay&apos;s list of servers: {error}</Alert>
      )}
      {help && <p className="mt-1.5 text-xs text-muted-foreground">{help}</p>}
    </div>
  );
}
