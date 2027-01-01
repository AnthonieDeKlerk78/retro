// Keep this order stable. Notes point to the section index on every device.
export const landmarks = [
  { name: 'Anchor', question: 'What’s holding us back?' },
  { name: 'Sun', question: 'What do we dream of?' },
  { name: 'Ship', question: 'What do we want to take with us?' },
  { name: 'Storm', question: 'What could stop us?' },
  { name: 'Island', question: 'What’s precious to us?' },
].map(item => ({ ...item, title: item.name + ' · ' + item.question }))
