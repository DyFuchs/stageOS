// scripts/health-check.js
// STAGE//OS Health Check — validates all phases implementation

const fs = require('fs');
const path = require('path');

const checks = [
  // Phase 1: CSS Chat Bubbles Fix
  { file: 'src/styles/theme.css', mustContain: '.ai-msg {', context: 'AI Chat messages base', severity: 'error' },
  { file: 'src/styles/theme.css', mustContain: '.chat-bubble {', context: 'Team Chat bubbles base', severity: 'error' },
  { file: 'src/styles/theme.css', mustContain: 'width: fit-content', context: 'Bubble fit-content width', severity: 'error' },
  { file: 'src/styles/theme.css', mustContain: 'max-width: 78%', context: 'Bubble max-width 78%', severity: 'error' },
  { file: 'src/styles/theme.css', mustContain: 'border-bottom-right-radius: 4px', context: 'User bubble radius', severity: 'error' },
  { file: 'src/styles/theme.css', mustContain: 'border-bottom-left-radius: 4px', context: 'Assistant bubble radius', severity: 'error' },
  { file: 'src/styles/theme.css', mustContain: 'box-shadow: 0 4px 14px rgba(0,0,0,0.22)', context: 'Bubble shadow', severity: 'error' },
  { file: 'src/styles/theme.css', mustContain: 'white-space: normal !important', context: 'Bubble wrap text', severity: 'error' },
  { file: 'src/styles/theme.css', mustContain: '.ai-msg br { display: none }', context: 'AI Chat messages BR hidden', severity: 'warning' },

  // Sanitization
  { file: 'src/js/modules/ai-chat.js', mustContain: 'esc(', context: 'innerHTML sanitization AI Chat', severity: 'error' },
  { file: 'src/js/modules/team.js', mustContain: 'esc(', context: 'innerHTML sanitization Team Chat', severity: 'error' },

  // Phase 2: Permission Helpers
  { file: 'src/js/store.js', mustContain: 'canEditMessage', context: 'Permission helper canEditMessage', severity: 'error' },
  { file: 'src/js/store.js', mustContain: 'canDeleteMessage', context: 'Permission helper canDeleteMessage', severity: 'error' },
  { file: 'src/js/store.js', mustContain: 'roleLevel', context: 'Role hierarchy', severity: 'error' },
  { file: 'src/js/store.js', mustContain: 'canManageRoles', context: 'Role management', severity: 'error' },

  // Phase 2: Team Chat UI
  { file: 'src/js/modules/team.js', mustContain: 'renderRolesTab', context: 'Roles & Permissions tab', severity: 'error' },
  { file: 'src/js/modules/team.js', mustContain: 'perm-matrix', context: 'Permissions matrix', severity: 'error' },
  { file: 'src/js/modules/team.js', mustContain: 'role-assign', context: 'Member role assignment', severity: 'error' },

  // Phase 2: Collab Broadcast
  { file: 'src/js/collab.js', mustContain: 'team-perm-change', context: 'Permission sync', severity: 'error' },
  { file: 'src/js/collab.js', mustContain: 'team-role-assign', context: 'Role assignment sync', severity: 'error' },

  // Phase 3: Multi-select + Bulk Delete (AI Chat)
  { file: 'src/js/modules/ai-chat.js', mustContain: 'msg-select-checkbox', context: 'Multi-select checkboxes AI Chat', severity: 'error' },
  { file: 'src/js/modules/ai-chat.js', mustContain: 'selectedMsgIds', context: 'Multi-select state AI Chat', severity: 'error' },
  { file: 'src/js/modules/ai-chat.js', mustContain: 'bulkDeleteMessages', context: 'Bulk delete AI Chat', severity: 'error' },
  { file: 'src/js/modules/ai-chat.js', mustContain: 'bulk-actions-bar', context: 'Bulk actions bar AI Chat', severity: 'error' },

  // Phase 3: Multi-select + Bulk Delete (Team Chat)
  { file: 'src/js/modules/team.js', mustContain: 'msg-select-checkbox', context: 'Multi-select checkboxes Team Chat', severity: 'error' },
  { file: 'src/js/modules/team.js', mustContain: 'selectedTeamMsgIds', context: 'Multi-select state Team Chat', severity: 'error' },
  { file: 'src/js/modules/team.js', mustContain: 'teamBulkDeleteMessages', context: 'Bulk delete Team Chat', severity: 'error' },
  { file: 'src/js/modules/team.js', mustContain: 'bulk-actions-bar', context: 'Bulk actions bar Team Chat', severity: 'error' },

  // Phase 4: Role badges CSS
  { file: 'src/styles/theme.css', mustContain: '.role-badge', context: 'Role badge styles', severity: 'error' },
];

function runChecks() {
  let passed = 0;
  let errors = 0;
  let warnings = 0;
  const results = [];

  for (const check of checks) {
    const filePath = path.join(__dirname, '..', check.file);
    let status = 'fail';
    let detail = '';

    try {
      if (fs.existsSync(filePath)) {
        const content = fs.readFileSync(filePath, 'utf-8');
        if (content.includes(check.mustContain)) {
          status = 'pass';
          passed++;
        } else {
          detail = `Missing: "${check.mustContain}"`;
          if (check.severity === 'error') errors++;
          else warnings++;
        }
      } else {
        detail = `File not found: ${check.file}`;
        if (check.severity === 'error') errors++;
        else warnings++;
      }
    } catch (e) {
      detail = `Error: ${e.message}`;
      if (check.severity === 'error') errors++;
      else warnings++;
    }

    const icon = status === 'pass' ? '✅' : (check.severity === 'error' ? '❌' : '⚠️');
    console.log(`${icon} ${check.file}: ${check.context}${detail ? ` (${detail})` : ''}`);
    results.push({ ...check, status, detail });
  }

  console.log(`\n📊 Results: ${passed} passed, ${errors} errors, ${warnings} warnings`);
  
  if (errors > 0) {
    process.exitCode = 1;
  }
}

runChecks();