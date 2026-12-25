// The questionnaire, downloaded separately because SurveyJS is large. AuditSession
// fetches it while the participant chats, so it is ready when they get there.
import { lazyScreen } from '../../lib/lazyScreen';

export default lazyScreen(() => import('./Questionnaire'));
