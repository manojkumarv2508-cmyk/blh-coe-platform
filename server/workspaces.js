// What each council department works on. The server validates against this, and the browser builds its screens from it.
// A "board" is a kanban list of items. status.id values are stored; `closed` = statuses that count as finished;
// `public` = statuses that make the item visible to students (Updates page).
const st = (...pairs) => pairs.map(([id, label]) => ({ id, label }));
const sel = (key, label, options) => ({ key, label, type: 'select', options });
const txt = (key, label, hint = '') => ({ key, label, type: 'text', hint });

export const DEPARTMENTS = ['Leadership & Administration', 'Operations', 'Research & Innovation', 'AI Technical & Engineering', 'Communications & Outreach'];

export const DISCUSSION = { kind: 'discussion', label: 'Discussion', icon: '💬', hint: 'Talk things through. Everyone on the council can comment; the owner and the people already in the thread are notified.',
  statuses: st(['open', 'Open'], ['resolved', 'Resolved']), closed: ['resolved'], fields: [] };

export const WORKSPACES = {
  'Leadership & Administration': {
    icon: '🏛️', tagline: 'Set direction, keep the council moving, and take the strongest ideas to the Super Admin. The President and Vice President coordinate here.',
    boards: [
      { kind: 'action', label: 'Actions & decisions', icon: '✅', hint: 'What the council has to decide or do. Give every item an owner and a date.',
        statuses: st(['open', 'Open'], ['doing', 'In progress'], ['done', 'Done']), closed: ['done'], fields: [sel('priority', 'Priority', ['Low', 'Medium', 'High'])] },
      { kind: 'deliverable', label: 'Deliverables tracker', icon: '📌', hint: 'Final deliverables and deadlines the President reviews.',
        statuses: st(['planned', 'Planned'], ['in_review', 'In review'], ['signed_off', 'Signed off']), closed: ['signed_off'], fields: [sel('from_dept', 'From department', DEPARTMENTS)] }
    ]
  },
  'Operations': {
    icon: '📋', tagline: 'Find programs for the students (hackathons, certifications, one-day programs, free credits) and keep the CoE running day to day.',
    boards: [
      { kind: 'program', label: 'Programs & opportunities', icon: '🎯', hint: 'Hackathons, certifications, workshops, free credits. Mark an item Announced to show it to students.',
        statuses: st(['idea', 'Idea'], ['planning', 'Planning'], ['announced', 'Announced'], ['running', 'Running'], ['done', 'Done'], ['dropped', 'Dropped']), closed: ['done', 'dropped'], public: ['announced', 'running'],
        fields: [sel('type', 'Type', ['Hackathon', 'Certification', 'One-day program', 'Workshop', 'Free credits', 'Other']), sel('cost', 'Cost', ['Free', 'Paid', 'Sponsored']), txt('organiser', 'Organiser'), txt('eligibility', 'Who can join')] },
      { kind: 'logistics', label: 'Logistics & lab usage', icon: '🏫', hint: 'Schedules, lab slots, resources and task closure.',
        statuses: st(['todo', 'To do'], ['doing', 'In progress'], ['done', 'Done']), closed: ['done'], fields: [txt('where', 'Where / what resource')] }
    ]
  },
  'Research & Innovation': {
    icon: '🔎', tagline: 'Spot GitHub tools, loop and harness engineering ideas, government use cases and other opportunities, turn the best into POCs and hand them to BLH.',
    boards: [
      { kind: 'idea', label: 'Opportunities & ideas', icon: '💡', hint: 'Anything worth exploring. Move it along as you research it, and turn strong ones into a proposal.',
        statuses: st(['spotted', 'Spotted'], ['researching', 'Researching'], ['poc', 'POC'], ['delivered', 'Delivered to BLH'], ['parked', 'Parked']), closed: ['delivered', 'parked'],
        fields: [sel('category', 'Category', ['GitHub tool', 'Loop engineering', 'Harness engineering', 'Government use case', 'Other']), sel('handoff', 'For BLH?', ['Yes, hand to BLH', 'Not yet'])] },
      { kind: 'poc', label: 'POC tracker', icon: '🧪', hint: 'Proof-of-concepts in progress and what has been handed over.',
        statuses: st(['scoping', 'Scoping'], ['building', 'Building'], ['demo_ready', 'Demo ready'], ['handed_over', 'Handed over']), closed: ['handed_over'], fields: [txt('stack', 'Stack / tools'), txt('demo', 'Demo link')] }
    ]
  },
  'AI Technical & Engineering': {
    icon: '🤖', tagline: 'Choose models, build intelligent apps, RAG and agents, and keep environments, compute and deployments healthy.',
    boards: [
      { kind: 'build', label: 'Builds & experiments', icon: '🛠️', hint: 'Models, RAG, agents and apps being built or tested.',
        statuses: st(['backlog', 'Backlog'], ['building', 'Building'], ['testing', 'Testing'], ['shipped', 'Shipped']), closed: ['shipped'], fields: [sel('type', 'Type', ['Model', 'RAG', 'Agent', 'App', 'Other']), txt('stack', 'Stack / tools')] },
      { kind: 'infra', label: 'Environments & compute', icon: '☁️', hint: 'Environments, deployments, monitoring and free credits (provider, amount, expiry).',
        statuses: st(['setup', 'Setting up'], ['running', 'Running'], ['issue', 'Has an issue'], ['retired', 'Retired']), closed: ['retired'], fields: [sel('type', 'Type', ['Environment', 'Deployment', 'Monitoring', 'Free credits']), txt('provider', 'Provider'), txt('credits', 'Credits / usage'), txt('expires', 'Expires')] }
    ]
  },
  'Communications & Outreach': {
    icon: '📣', tagline: 'Announce what is happening, tell the success stories, and connect students, faculty and stakeholders with the CoE.',
    boards: [
      { kind: 'announce', label: 'Announcements & stories', icon: '📣', hint: 'Draft, review, then Publish. Published items appear for students on their Updates page.',
        statuses: st(['draft', 'Draft'], ['review', 'In review'], ['published', 'Published']), closed: ['published'], public: ['published'], fields: [sel('audience', 'Audience', ['Students', 'Faculty', 'Public / social', 'BLH']), txt('channel', 'Channel')] },
      { kind: 'outreach', label: 'Stakeholders & outreach', icon: '🤝', hint: 'People and organisations to bring in, and the use cases and requirements they bring.',
        statuses: st(['lead', 'Lead'], ['contacted', 'Contacted'], ['in_talks', 'In talks'], ['partnered', 'Partnered'], ['closed_out', 'Closed']), closed: ['partnered', 'closed_out'], fields: [txt('org', 'Organisation'), txt('contact', 'Contact person'), txt('use_case', 'Use case / requirement')] }
    ]
  }
};
