import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {reviewBoardPage} from '../experimental/review-v1-ui.js';

test('review board uses the responsive shell without losing advisory and theme controls',()=>{
 const {html,csp}=reviewBoardPage('b');
 const css=html.match(/<style>([\s\S]*?)<\/style>/)?.[1];
 assert.ok(css,'page contains one inlined stylesheet');
 assert.match(html,/<aside class="sidebar">/);
 assert.match(html,/<nav aria-label="Board navigation">/);
 assert.match(html,/href="#observed-board"/);
 assert.match(html,/id="observed-board"/);
 assert.match(html,/<section class="observed-board"[^>]*aria-label="Advisory observed task candidates">/);
 assert.match(html,/id="theme-toggle"/);
 assert.match(html,/id="status" role="status"/);
 assert.match(html,/authorized reviewer’s approval transitions a task to completed/);
 assert.match(html,/No standalone Complete action is offered; an authorized reviewer’s approval transitions a task to completed/);
 assert.match(html,/id="action-approve" name="action" value="approve">Approve/);
 assert.doesNotMatch(html,/No task completion/);
 assert.match(css,/\.sidebar\{[^}]*position:relative/);
 assert.match(css,/@media\(max-width:760px\)/);
 assert.match(css,/\.safety-note p\{[^}]*color:#835b22/);
 assert.match(css,/prefers-reduced-motion/);
 assert.ok(csp.includes(`style-src 'sha256-${createHash('sha256').update(css).digest('base64')}'`));
});
