// Preparation roadmaps — plain data, no JSX, so a human can review the syllabus
// content without reading any component.
//
// WHAT THIS IS: a checklist of subjects and topics in a suggested study order,
// grouped into stages. The student ticks topics off; nothing here reads their
// test results. There are deliberately NO weightages, "expected marks" or
// "most important topics" — we have no verified data for those and a made-up
// number would send a student the wrong way.
//
// WHERE IT COMES FROM: the commonly published syllabus for each exam, written
// from the official syllabus documents as best we know them. It has NOT been
// checked against this year's notification. The page says so on every roadmap.
// Exams marked `volatile` change their syllabus or pattern between years and
// say so in `caveat`.
//
// SHAPE
//   ROADMAPS[examId] = {
//     about:    one factual line about the exam's sections (no marks/numbers that change),
//     volatile: true if the syllabus/pattern is known to change year to year,
//     caveat:   optional exam-specific warning shown above the roadmap,
//     stages:   [{ id, name, purpose }]  — the order a student works through,
//     subjects: [{ id, name, kind?, topics: { [stageId]: [topic names] } }]
//   }
//   kind: 'tasks' marks a subject that is a to-do list rather than syllabus
//   topics (practice, revision, "pick your own domain subjects"). Those get no
//   "Notes" action. The array order inside a stage is the suggested study order,
//   which is OUR suggestion, not an official one.
//
// Topic names must be unique within a subject (they are slugged into the
// localStorage tick ids — renaming a topic un-ticks it for existing users).

export const ROADMAP_LAST_REVIEWED = 'October 2026';

const PRACTICE_SUBJECT = (practice, revision) => ({
  id: 'practice',
  name: 'Practice and revision',
  kind: 'tasks',
  topics: { practice, revision },
});

export const ROADMAPS = {
  // ─────────────────────────────────────────────────────────────── JEE Main
  jee: {
    about: 'Physics, Chemistry and Mathematics, at Class 11 and Class 12 level.',
    volatile: false,
    caveat: 'NTA has trimmed the Chemistry and Mathematics syllabus in recent years. Topics whose current status we were not sure of are left out of this list, so check the notification for anything you do not see here.',
    stages: [
      { id: 'foundation', name: 'Foundation', purpose: 'Class 11 basics, in the order the ideas build on each other.' },
      { id: 'core', name: 'Core', purpose: 'The remaining Class 11 chapters and all of Class 12.' },
      { id: 'practice', name: 'Practice', purpose: 'No new topics. Solve problems chapter by chapter and previous papers.' },
      { id: 'revision', name: 'Revision', purpose: 'No new topics. Mostly full-length mock tests and fixing what they expose.' },
    ],
    subjects: [
      { id: 'physics', name: 'Physics', topics: {
        foundation: ['Units and Measurements', 'Kinematics', 'Laws of Motion', 'Work, Energy and Power', 'Gravitation', 'Properties of Solids and Liquids'],
        core: ['Rotational Motion', 'Thermodynamics', 'Kinetic Theory of Gases', 'Oscillations and Waves', 'Electrostatics', 'Current Electricity', 'Magnetic Effects of Current and Magnetism', 'Electromagnetic Induction and Alternating Currents', 'Electromagnetic Waves', 'Optics', 'Dual Nature of Matter and Radiation', 'Atoms and Nuclei', 'Electronic Devices'],
      } },
      { id: 'chemistry', name: 'Chemistry', topics: {
        foundation: ['Some Basic Concepts of Chemistry (Mole Concept)', 'Atomic Structure', 'Classification of Elements and Periodicity', 'Chemical Bonding and Molecular Structure', 'Chemical Thermodynamics', 'Equilibrium', 'Redox Reactions', 'General Organic Chemistry (including Isomerism)', 'Hydrocarbons'],
        core: ['Solutions', 'Electrochemistry', 'Chemical Kinetics', 'p-Block Elements', 'd- and f-Block Elements', 'Coordination Compounds', 'Haloalkanes and Haloarenes', 'Alcohols, Phenols and Ethers', 'Aldehydes, Ketones and Carboxylic Acids', 'Amines', 'Biomolecules', 'Purification and Characterisation of Organic Compounds', 'Principles of Practical Chemistry (Qualitative Analysis)'],
      } },
      { id: 'maths', name: 'Mathematics', topics: {
        foundation: ['Sets, Relations and Functions', 'Complex Numbers and Quadratic Equations', 'Sequences and Series', 'Permutations and Combinations', 'Binomial Theorem', 'Trigonometry', 'Straight Lines', 'Circles'],
        core: ['Matrices and Determinants', 'Limits, Continuity and Differentiability', 'Applications of Derivatives', 'Integral Calculus (Indefinite and Definite Integrals)', 'Area Under Curves', 'Differential Equations', 'Parabola, Ellipse and Hyperbola', 'Three-Dimensional Geometry', 'Vector Algebra', 'Statistics', 'Probability'],
      } },
      PRACTICE_SUBJECT(
        ['Solve chapter-wise questions after finishing each chapter', 'Solve previous years’ JEE Main papers', 'Take timed sectional tests on the chapters you have finished'],
        ['Take full-length mock tests in exam conditions', 'Go through every wrong answer and write down why it went wrong', 'Keep a one-page formula sheet per subject and revise it', 'Go back to the chapters you found hardest'],
      ),
    ],
  },

  // ───────────────────────────────────────────────────────────── JEE Advanced
  jee_adv: {
    about: 'Physics, Chemistry and Mathematics. It builds on the JEE Main syllabus and goes deeper.',
    volatile: true,
    caveat: 'The syllabus is released each year by the IIT that organises JEE Advanced, and it has changed between years. This list is the long-standing core. Check the current brochure before you rely on it, especially for Chemistry.',
    stages: [
      { id: 'foundation', name: 'Foundation', purpose: 'The JEE Main-level base. Advanced questions assume you already have it.' },
      { id: 'core', name: 'Core', purpose: 'The remaining chapters, studied to Advanced depth.' },
      { id: 'practice', name: 'Practice', purpose: 'No new topics. Multi-concept problems and previous Advanced papers.' },
      { id: 'revision', name: 'Revision', purpose: 'No new topics. Full-length Advanced-style mock tests and fixing what they expose.' },
    ],
    subjects: [
      { id: 'physics', name: 'Physics', topics: {
        foundation: ['Units, Dimensions and Experimental Measurements', 'Kinematics', 'Laws of Motion and Friction', 'Work, Energy and Power', 'Impulse, Momentum and Collisions', 'Rotational Motion', 'Gravitation'],
        core: ['Fluid Mechanics', 'Simple Harmonic Motion', 'Waves and Sound', 'Thermal Physics (Calorimetry, Heat Transfer, Kinetic Theory)', 'Laws of Thermodynamics', 'Electrostatics', 'Current Electricity', 'Magnetism and Magnetic Effects of Current', 'Electromagnetic Induction and AC', 'Electromagnetic Waves (qualitative)', 'Geometrical Optics', 'Wave Optics', 'Modern Physics (Photoelectric Effect, Atoms, Nuclei, X-rays)'],
      } },
      { id: 'chemistry', name: 'Chemistry', topics: {
        foundation: ['Mole Concept and Stoichiometry', 'Gaseous and Liquid States', 'Atomic Structure', 'Chemical Bonding', 'Periodic Properties', 'Chemical Energetics (Thermodynamics)', 'Chemical and Ionic Equilibrium', 'General Organic Chemistry and Isomerism', 'Hydrocarbons'],
        core: ['Electrochemistry', 'Chemical Kinetics', 'Solutions', 'Solid State', 'Surface Chemistry', 's-Block and p-Block Elements', 'd- and f-Block Elements', 'Coordination Compounds', 'Isolation of Metals', 'Qualitative Analysis', 'Haloalkanes and Haloarenes', 'Alcohols, Phenols and Ethers', 'Carbonyl Compounds', 'Carboxylic Acids and Derivatives', 'Amines', 'Biomolecules and Polymers', 'Practical Organic Chemistry'],
      } },
      { id: 'maths', name: 'Mathematics', topics: {
        foundation: ['Quadratic Equations and Expressions', 'Complex Numbers', 'Sequences and Series', 'Permutations and Combinations', 'Binomial Theorem', 'Trigonometry', 'Straight Lines and Circles'],
        core: ['Matrices and Determinants', 'Probability', 'Parabola, Ellipse and Hyperbola', 'Functions, Limits and Continuity', 'Differentiability and its Applications', 'Integral Calculus and Area Under Curves', 'Differential Equations', 'Vectors', 'Three-Dimensional Geometry', 'Inverse Trigonometric Functions and Solution of Triangles'],
      } },
      PRACTICE_SUBJECT(
        ['Solve multi-concept problems chapter by chapter', 'Solve previous years’ JEE Advanced papers', 'Practise the question types Advanced uses (multiple correct, numerical, paragraph-based)'],
        ['Take full-length Advanced-style mock tests in exam conditions', 'Go through every wrong answer and write down why it went wrong', 'Revise your own notes and formula sheet', 'Go back to the chapters that cost you the most marks in mocks'],
      ),
    ],
  },

  // ───────────────────────────────────────────────────────────────── NEET UG
  neet: {
    about: 'Physics, Chemistry and Biology, based on Class 11 and Class 12 NCERT.',
    volatile: false,
    caveat: 'The NEET syllabus was restructured in 2024. A few Chemistry and Biology topics that appeared in older lists (for example some Class 12 Biology applied topics) are left out here because we were not sure they are still included. Check the current notification.',
    stages: [
      { id: 'foundation', name: 'Foundation', purpose: 'Class 11 NCERT first. Read the book itself, not only a summary.' },
      { id: 'core', name: 'Core', purpose: 'Class 12 NCERT.' },
      { id: 'practice', name: 'Practice', purpose: 'No new topics. Chapter-wise questions and previous NEET papers.' },
      { id: 'revision', name: 'Revision', purpose: 'No new topics. Full-length mock tests and re-reading NCERT.' },
    ],
    subjects: [
      { id: 'physics', name: 'Physics', topics: {
        foundation: ['Units and Measurements', 'Kinematics', 'Laws of Motion', 'Work, Energy and Power', 'Rotational Motion', 'Gravitation', 'Properties of Solids and Liquids', 'Thermodynamics', 'Kinetic Theory of Gases', 'Oscillations and Waves'],
        core: ['Electrostatics', 'Current Electricity', 'Magnetic Effects of Current and Magnetism', 'Electromagnetic Induction and Alternating Currents', 'Electromagnetic Waves', 'Optics', 'Dual Nature of Matter and Radiation', 'Atoms and Nuclei', 'Electronic Devices'],
      } },
      { id: 'chemistry', name: 'Chemistry', topics: {
        foundation: ['Some Basic Concepts of Chemistry (Mole Concept)', 'Atomic Structure', 'Classification of Elements and Periodicity', 'Chemical Bonding and Molecular Structure', 'Chemical Thermodynamics', 'Equilibrium', 'Redox Reactions', 'Basic Principles of Organic Chemistry', 'Purification and Characterisation of Organic Compounds', 'Hydrocarbons'],
        core: ['Solutions', 'Electrochemistry', 'Chemical Kinetics', 'p-Block Elements', 'd- and f-Block Elements', 'Coordination Compounds', 'Haloalkanes and Haloarenes', 'Alcohols, Phenols and Ethers', 'Aldehydes, Ketones and Carboxylic Acids', 'Amines', 'Biomolecules', 'Principles of Practical Chemistry'],
      } },
      { id: 'biology', name: 'Biology', topics: {
        foundation: ['The Living World', 'Biological Classification', 'Plant Kingdom', 'Animal Kingdom', 'Morphology of Flowering Plants', 'Anatomy of Flowering Plants', 'Structural Organisation in Animals', 'Cell: The Unit of Life', 'Biomolecules', 'Cell Cycle and Cell Division', 'Transport in Plants', 'Mineral Nutrition', 'Photosynthesis in Higher Plants', 'Respiration in Plants', 'Plant Growth and Development', 'Digestion and Absorption', 'Breathing and Exchange of Gases', 'Body Fluids and Circulation', 'Excretory Products and their Elimination', 'Locomotion and Movement', 'Neural Control and Coordination', 'Chemical Coordination and Integration'],
        core: ['Sexual Reproduction in Flowering Plants', 'Human Reproduction', 'Reproductive Health', 'Principles of Inheritance and Variation', 'Molecular Basis of Inheritance', 'Evolution', 'Human Health and Disease', 'Microbes in Human Welfare', 'Biotechnology: Principles and Processes', 'Biotechnology and its Applications', 'Organisms and Populations', 'Ecosystem', 'Biodiversity and Conservation'],
      } },
      PRACTICE_SUBJECT(
        ['Solve chapter-wise questions after finishing each chapter', 'Solve previous years’ NEET papers', 'Take timed subject-wise tests'],
        ['Take full-length mock tests in exam conditions', 'Re-read NCERT line by line for Biology and Chemistry', 'Go through every wrong answer and write down why it went wrong', 'Revise formulas, reactions and diagrams from your own notes'],
      ),
    ],
  },

  // ───────────────────────────────────────────────────────────────── UPSC CSE
  upsc: {
    about: 'Prelims (General Studies and CSAT), Mains (Essay, four General Studies papers, optional subject) and the Interview.',
    volatile: true,
    caveat: 'UPSC revises its notification, and the Mains optional subject is your own choice, so it is not covered here. The Interview (Personality Test) is not covered either. Read the current UPSC notification and syllabus at upsc.gov.in before you plan.',
    stages: [
      { id: 'foundation', name: 'Foundation', purpose: 'NCERT-level base across the subjects. Read the whole syllabus once before going deep.' },
      { id: 'core', name: 'Core', purpose: 'Standard-reference depth for Prelims and for Mains General Studies.' },
      { id: 'practice', name: 'Practice', purpose: 'No new topics. Prelims questions and Mains answer writing, ongoing from the start.' },
      { id: 'revision', name: 'Revision', purpose: 'No new topics. Revise your own notes and take full-length tests.' },
    ],
    subjects: [
      { id: 'history', name: 'History and Culture', topics: {
        foundation: ['Ancient India', 'Medieval India', 'Modern India (1757 to 1947)', 'Indian National Movement'],
        core: ['Post-Independence India', 'Indian Art and Culture', 'World History (Industrial Revolution, World Wars, Decolonisation)', 'Indian Society and Social Issues'],
      } },
      { id: 'polity', name: 'Polity and Governance', topics: {
        foundation: ['Constitutional Framework (Preamble, Fundamental Rights, Directive Principles, Fundamental Duties)', 'Union Executive and Parliament', 'Judiciary'],
        core: ['Federalism and Centre-State Relations', 'Local Government (Panchayati Raj and Municipalities)', 'Constitutional and Statutory Bodies', 'Elections and Representation of the People Act', 'Governance, Transparency and Accountability'],
      } },
      { id: 'geography', name: 'Geography', topics: {
        foundation: ['Physical Geography (Geomorphology, Climatology, Oceanography)', 'Indian Physiography and Drainage', 'Indian Climate, Soils and Natural Vegetation'],
        core: ['Resources, Agriculture and Industries in India', 'Human Geography (Population, Settlements, Migration)', 'World Geography'],
      } },
      { id: 'economy', name: 'Economy', topics: {
        foundation: ['Basic Concepts (GDP, Inflation, Growth and Development)', 'Banking and Monetary Policy'],
        core: ['Fiscal Policy and the Budget', 'Taxation (including GST)', 'External Sector (Balance of Payments, Trade, WTO)', 'Agriculture and Food Security', 'Industry and Infrastructure', 'Poverty, Inclusion and Social Sector'],
      } },
      { id: 'environment', name: 'Environment and Science', topics: {
        foundation: ['Ecology and Ecosystems', 'Biodiversity and its Conservation', 'General Science (school level)'],
        core: ['Climate Change and International Conventions', 'Pollution and Environmental Laws', 'Space, IT and Biotechnology developments', 'Intellectual Property Rights'],
      } },
      { id: 'ir', name: 'International Relations and Security', topics: {
        core: ['India and its Neighbours', 'India’s Bilateral and Regional Groupings', 'International Institutions', 'Internal Security Challenges'],
      } },
      { id: 'ethics', name: 'Ethics (Mains General Studies IV)', topics: {
        core: ['Ethics and Human Interface', 'Attitude', 'Aptitude and Emotional Intelligence', 'Public/Civil Service Values and Ethics in Governance', 'Probity in Governance', 'Case Studies'],
      } },
      { id: 'csat', name: 'CSAT (Prelims Paper II)', topics: {
        foundation: ['Reading Comprehension', 'Basic Numeracy', 'Data Interpretation'],
        core: ['Logical Reasoning and Analytical Ability', 'Decision Making and Problem Solving', 'General Mental Ability'],
      } },
      PRACTICE_SUBJECT(
        ['Follow current affairs from one daily source and keep short notes', 'Solve previous years’ Prelims papers', 'Practise CSAT questions regularly', 'Practise Mains answer writing within the time limit', 'Practise essay writing'],
        ['Take full-length Prelims mock tests in exam conditions', 'Revise your own notes subject by subject', 'Revise current-affairs notes in batches', 'Go through every wrong answer and write down why it went wrong'],
      ),
    ],
  },

  // ───────────────────────────────────────────────────────────────── IBPS PO
  ibps: {
    about: 'Prelims (English, Quantitative Aptitude, Reasoning), Mains (Reasoning and Computer Aptitude, General/Economy/Banking Awareness, English, Data Analysis, plus a descriptive paper) and an Interview.',
    volatile: false,
    caveat: 'IBPS publishes the exam pattern but not a detailed topic list. The topics below are the ones commonly tested and widely published, not an official syllabus. The Interview is not covered here.',
    stages: [
      { id: 'foundation', name: 'Foundation', purpose: 'Prelims-level basics in all three sections.' },
      { id: 'core', name: 'Core', purpose: 'Mains-level topics and the harder question types.' },
      { id: 'practice', name: 'Practice', purpose: 'No new topics. Speed and accuracy work with timed sets.' },
      { id: 'revision', name: 'Revision', purpose: 'No new topics. Full-length tests for Prelims and Mains.' },
    ],
    subjects: [
      { id: 'quant', name: 'Quantitative Aptitude', topics: {
        foundation: ['Simplification and Approximation', 'Number Series', 'Quadratic Equations', 'Percentage', 'Ratio and Proportion', 'Average', 'Profit and Loss', 'Simple and Compound Interest', 'Time and Work', 'Time, Speed and Distance'],
        core: ['Mixtures and Alligations', 'Ages', 'Permutation and Combination', 'Probability', 'Mensuration', 'Data Interpretation (Tables, Bar, Line, Pie, Caselets)', 'Data Sufficiency'],
      } },
      { id: 'reasoning', name: 'Reasoning Ability', topics: {
        foundation: ['Syllogism', 'Inequalities', 'Coding-Decoding', 'Blood Relations', 'Direction Sense', 'Order and Ranking', 'Alphanumeric Series'],
        core: ['Seating Arrangement (Linear and Circular)', 'Puzzles', 'Input-Output', 'Data Sufficiency', 'Statement-based Reasoning (Assumptions, Conclusions, Course of Action)'],
      } },
      { id: 'english', name: 'English Language', topics: {
        foundation: ['Reading Comprehension', 'Error Spotting', 'Fill in the Blanks', 'Vocabulary (Synonyms, Antonyms, Word Usage)'],
        core: ['Cloze Test', 'Para Jumbles', 'Sentence Improvement', 'Phrase Replacement', 'Descriptive Writing (Letter and Essay)'],
      } },
      { id: 'awareness', name: 'General, Economy and Banking Awareness', topics: {
        core: ['Banking Terms and the Role of RBI', 'Monetary Policy Basics', 'Financial Institutions and Regulators', 'Budget and Economic Survey Basics', 'Insurance and Financial Markets Basics', 'Static General Knowledge (Important Days, Awards, Books, Organisations)', 'Current Affairs, especially banking and economy'],
      } },
      { id: 'computer', name: 'Computer Aptitude', topics: {
        core: ['Computer Fundamentals', 'Hardware and Software', 'Operating Systems', 'MS Office', 'Networking and Internet', 'Database Basics', 'Cyber Security Basics'],
      } },
      PRACTICE_SUBJECT(
        ['Solve timed sets on one section at a time', 'Practise the speed-based question types until they stop costing time', 'Solve previous years’ IBPS PO papers'],
        ['Take full-length Prelims mock tests with the real sectional time limits', 'Take full-length Mains mock tests', 'Go through every wrong answer and write down why it went wrong', 'Revise banking and current-affairs notes'],
      ),
    ],
  },

  // ───────────────────────────────────────────────────────────────── SSC CGL
  ssc: {
    about: 'Tier 1 covers Reasoning, General Awareness, Quantitative Aptitude and English. Tier 2 is a deeper paper in the same areas.',
    volatile: true,
    caveat: 'SSC has changed the CGL pattern and the Tier 2 structure in recent years, and the posts you apply for decide which papers you take. Check the current notification for the pattern, and for Statistics, Computer Knowledge and other post-specific papers, which are not covered here.',
    stages: [
      { id: 'foundation', name: 'Foundation', purpose: 'Concepts and basic-level questions in every section.' },
      { id: 'core', name: 'Core', purpose: 'Harder question types and the Tier 2 level of each topic.' },
      { id: 'practice', name: 'Practice', purpose: 'No new topics. Speed and accuracy work with timed sets.' },
      { id: 'revision', name: 'Revision', purpose: 'No new topics. Full-length tests for each tier.' },
    ],
    subjects: [
      { id: 'quant', name: 'Quantitative Aptitude', topics: {
        foundation: ['Number System', 'Simplification', 'Percentage', 'Ratio and Proportion', 'Average', 'Profit and Loss', 'Discount', 'Simple and Compound Interest', 'Time and Work', 'Time, Speed and Distance', 'Mixtures and Alligations'],
        core: ['Algebra', 'Geometry (Triangles, Circles, Polygons)', 'Mensuration (2D and 3D)', 'Trigonometry (Ratios, Identities, Heights and Distances)', 'Data Interpretation'],
      } },
      { id: 'reasoning', name: 'General Intelligence and Reasoning', topics: {
        foundation: ['Analogy', 'Classification (Odd One Out)', 'Series', 'Coding-Decoding', 'Blood Relations', 'Direction Sense', 'Ranking and Order'],
        core: ['Venn Diagrams', 'Syllogism', 'Mathematical Operations', 'Calendar and Clock', 'Missing Numbers', 'Non-verbal Reasoning (Paper Folding, Embedded Figures, Mirror and Water Images, Counting Figures)'],
      } },
      { id: 'english', name: 'English Comprehension', topics: {
        foundation: ['Reading Comprehension', 'Error Spotting', 'Fill in the Blanks', 'Synonyms and Antonyms', 'Spelling Errors'],
        core: ['Cloze Test', 'Sentence Improvement', 'Para Jumbles', 'Idioms and Phrases', 'One-Word Substitution', 'Active and Passive Voice', 'Direct and Indirect Speech'],
      } },
      { id: 'gk', name: 'General Awareness', topics: {
        foundation: ['History (Ancient, Medieval, Modern)', 'Geography', 'Indian Polity', 'General Science (school level Physics, Chemistry, Biology)'],
        core: ['Indian Economy Basics', 'Static General Knowledge (Books and Authors, Awards, Important Days)', 'Current Affairs'],
      } },
      PRACTICE_SUBJECT(
        ['Solve timed sets on one section at a time', 'Solve previous years’ SSC CGL papers', 'Practise the quick-solve methods for arithmetic and reasoning'],
        ['Take full-length Tier 1 mock tests in exam conditions', 'Take Tier 2 style tests once Tier 1 level is comfortable', 'Go through every wrong answer and write down why it went wrong', 'Revise current-affairs and static GK notes'],
      ),
    ],
  },

  // ─────────────────────────────────────────────────────────────────── GATE CS
  gate: {
    about: 'General Aptitude, Engineering Mathematics and the core Computer Science subjects.',
    volatile: false,
    caveat: 'The syllabus is published each year by the IIT that organises GATE and has been fairly stable for Computer Science, but confirm the current version on the official GATE website. This roadmap covers Computer Science and Information Technology only.',
    stages: [
      { id: 'foundation', name: 'Foundation', purpose: 'Mathematics, programming and digital logic. Later subjects lean on these.' },
      { id: 'core', name: 'Core', purpose: 'The core computer science subjects, from architecture and systems to theory.' },
      { id: 'practice', name: 'Practice', purpose: 'No new topics. Numerical-answer and multiple-select practice, previous GATE papers.' },
      { id: 'revision', name: 'Revision', purpose: 'No new topics. Full-length mock tests and short revision notes.' },
    ],
    subjects: [
      { id: 'aptitude', name: 'General Aptitude', topics: {
        foundation: ['Verbal Ability (Grammar, Sentence Completion, Reading Comprehension)', 'Numerical Ability (Arithmetic, Percentages, Ratios, Time and Work)', 'Data Interpretation and Analytical Reasoning'],
      } },
      { id: 'math', name: 'Engineering Mathematics', topics: {
        foundation: ['Propositional and First-Order Logic', 'Sets, Relations and Functions', 'Linear Algebra (Matrices, Determinants, Eigenvalues)', 'Calculus (Limits, Continuity, Maxima and Minima, Integration)', 'Probability and Statistics'],
        core: ['Partial Orders and Lattices, Monoids and Groups', 'Graph Theory (Connectivity, Matching, Colouring)', 'Combinatorics (Counting, Recurrence Relations, Generating Functions)'],
      } },
      { id: 'digital', name: 'Digital Logic', topics: {
        foundation: ['Boolean Algebra and Minimisation', 'Combinational Circuits', 'Sequential Circuits', 'Number Representations and Computer Arithmetic'],
      } },
      { id: 'programming', name: 'Programming and Data Structures', topics: {
        foundation: ['Programming in C', 'Recursion', 'Arrays, Stacks and Queues', 'Linked Lists', 'Trees and Binary Search Trees', 'Binary Heaps', 'Graphs'],
      } },
      { id: 'algorithms', name: 'Algorithms', topics: {
        core: ['Asymptotic Analysis (Time and Space Complexity)', 'Searching, Sorting and Hashing', 'Divide and Conquer', 'Greedy Algorithms', 'Dynamic Programming', 'Graph Traversals', 'Minimum Spanning Trees and Shortest Paths'],
      } },
      { id: 'coa', name: 'Computer Organization and Architecture', topics: {
        core: ['Machine Instructions and Addressing Modes', 'ALU, Data Path and Control Unit', 'Instruction Pipelining', 'Memory Hierarchy (Cache, Main Memory, Secondary Storage)', 'I/O Interface'],
      } },
      { id: 'os', name: 'Operating Systems', topics: {
        core: ['System Calls, Processes and Threads', 'Inter-Process Communication and Synchronisation', 'Deadlock', 'CPU and I/O Scheduling', 'Memory Management and Virtual Memory', 'File Systems'],
      } },
      { id: 'dbms', name: 'Databases', topics: {
        core: ['ER Model', 'Relational Model (Relational Algebra, Tuple Calculus)', 'SQL', 'Integrity Constraints and Normal Forms', 'File Organisation and Indexing (B and B+ Trees)', 'Transactions and Concurrency Control'],
      } },
      { id: 'cn', name: 'Computer Networks', topics: {
        core: ['Layering: OSI and TCP/IP', 'Switching, Medium Access and Error Control', 'IP Addressing and Routing', 'TCP, UDP and Congestion Control', 'Application Layer Protocols (DNS, SMTP, HTTP, FTP)'],
      } },
      { id: 'toc', name: 'Theory of Computation', topics: {
        core: ['Regular Expressions and Finite Automata', 'Context-Free Grammars and Push-Down Automata', 'Regular and Context-Free Languages, Pumping Lemma', 'Turing Machines and Undecidability'],
      } },
      { id: 'compiler', name: 'Compiler Design', topics: {
        core: ['Lexical Analysis', 'Parsing', 'Syntax-Directed Translation', 'Runtime Environments', 'Intermediate Code Generation', 'Local Optimisation and Data Flow Analysis'],
      } },
      PRACTICE_SUBJECT(
        ['Solve previous years’ GATE questions topic by topic', 'Practise numerical-answer and multiple-select questions', 'Practise General Aptitude questions regularly'],
        ['Take full-length mock tests in exam conditions', 'Go through every wrong answer and write down why it went wrong', 'Keep short revision notes per subject and revise them', 'Go back to the subjects that cost you the most marks in mocks'],
      ),
    ],
  },

  // ───────────────────────────────────────────────────────────────────── NDA
  nda: {
    about: 'A written exam with Mathematics and a General Ability Test (English and General Knowledge), followed by the SSB interview.',
    volatile: false,
    caveat: 'This covers the written exam only. The SSB interview and the physical and medical standards are not covered. Confirm the current syllabus in the UPSC NDA notification.',
    stages: [
      { id: 'foundation', name: 'Foundation', purpose: 'Class 10 to 12 basics in Mathematics, grammar, and school-level science.' },
      { id: 'core', name: 'Core', purpose: 'The remaining syllabus: higher Mathematics and General Knowledge.' },
      { id: 'practice', name: 'Practice', purpose: 'No new topics. Timed sets and previous NDA papers.' },
      { id: 'revision', name: 'Revision', purpose: 'No new topics. Full-length tests covering both papers.' },
    ],
    subjects: [
      { id: 'maths', name: 'Mathematics', topics: {
        foundation: ['Algebra (Sets, Complex Numbers, Progressions, Quadratic Equations, Logarithms)', 'Permutations, Combinations and Binomial Theorem', 'Trigonometry (Ratios, Identities, Heights and Distances)', 'Matrices and Determinants'],
        core: ['Analytical Geometry of Two Dimensions', 'Analytical Geometry of Three Dimensions', 'Differential Calculus', 'Integral Calculus and Differential Equations', 'Vector Algebra', 'Statistics', 'Probability'],
      } },
      { id: 'english', name: 'English', topics: {
        foundation: ['Grammar and Usage', 'Vocabulary (Synonyms, Antonyms)', 'Spotting Errors'],
        core: ['Reading Comprehension', 'Sentence Arrangement and Cohesion'],
      } },
      { id: 'science', name: 'General Science', topics: {
        foundation: ['Physics (school level: Motion, Force, Work and Energy, Heat, Light, Electricity, Magnetism)', 'Chemistry (school level: Matter, Atoms, Acids and Bases, Carbon Compounds)', 'Biology (school level: Cells, Human Body, Plants, Nutrition, Diseases)'],
      } },
      { id: 'gk', name: 'History, Geography and Current Events', topics: {
        core: ['History of India (including the Freedom Movement)', 'Geography (Earth, Climate, India’s Physical Features, Resources)', 'Current Events and Defence-related Awareness'],
      } },
      PRACTICE_SUBJECT(
        ['Solve Mathematics in timed sets, chapter by chapter', 'Solve previous years’ NDA papers', 'Read one daily source for current events and keep short notes'],
        ['Take full-length tests covering both papers', 'Go through every wrong answer and write down why it went wrong', 'Revise formulas and notes'],
      ),
    ],
  },

  // ───────────────────────────────────────────────────────────────── RRB NTPC
  rrb: {
    about: 'Computer-based tests in Mathematics, General Intelligence and Reasoning, and General Awareness. Some posts add a typing or skill test.',
    volatile: true,
    caveat: 'The stages, posts and papers differ between RRB notifications, and the topic list comes from the commonly published syllabus. Confirm it in the current RRB NTPC notification, including any typing or skill test for your post.',
    stages: [
      { id: 'foundation', name: 'Foundation', purpose: 'Basic arithmetic and reasoning, and school-level General Awareness.' },
      { id: 'core', name: 'Core', purpose: 'The remaining topics and the harder question types.' },
      { id: 'practice', name: 'Practice', purpose: 'No new topics. Speed work with timed sets and previous papers.' },
      { id: 'revision', name: 'Revision', purpose: 'No new topics. Full-length tests for each stage.' },
    ],
    subjects: [
      { id: 'maths', name: 'Mathematics', topics: {
        foundation: ['Number System', 'BODMAS and Simplification', 'Decimals and Fractions', 'LCM and HCF', 'Ratio and Proportion', 'Percentages', 'Square Roots'],
        core: ['Profit and Loss', 'Simple and Compound Interest', 'Time and Work', 'Time and Distance', 'Age Calculations', 'Calendar and Clock', 'Mensuration', 'Algebra', 'Geometry and Trigonometry', 'Elementary Statistics'],
      } },
      { id: 'reasoning', name: 'General Intelligence and Reasoning', topics: {
        foundation: ['Analogies', 'Alphabetical and Numerical Series', 'Coding and Decoding', 'Mathematical Operations', 'Relationships', 'Directions'],
        core: ['Syllogism', 'Venn Diagrams', 'Jumbling', 'Data Interpretation and Sufficiency', 'Conclusions and Decision Making', 'Similarities and Differences', 'Analytical Reasoning', 'Classification', 'Statement, Arguments and Assumptions'],
      } },
      { id: 'awareness', name: 'General Awareness', topics: {
        foundation: ['General Science (school level)', 'Indian History', 'Geography', 'Indian Polity and Constitution'],
        core: ['Indian Economy Basics', 'Art and Culture, Monuments and Places', 'Games and Sports', 'Computer Basics', 'Environmental Issues', 'Current Events'],
      } },
      PRACTICE_SUBJECT(
        ['Solve timed sets on one section at a time', 'Solve previous years’ RRB NTPC papers', 'Practise quick calculation methods'],
        ['Take full-length mock tests in exam conditions', 'Go through every wrong answer and write down why it went wrong', 'Revise current affairs and static GK notes'],
      ),
    ],
  },

  // ─────────────────────────────────────────────────────────────────────── CAT
  cat: {
    about: 'Three sections: Verbal Ability and Reading Comprehension, Data Interpretation and Logical Reasoning, and Quantitative Ability.',
    volatile: true,
    caveat: 'The IIMs do not publish a fixed syllabus and the pattern changes between years. These are the areas commonly tested, not an official list. Read the current CAT notification for the pattern.',
    stages: [
      { id: 'foundation', name: 'Foundation', purpose: 'Build the basics of each section, with no time pressure yet.' },
      { id: 'core', name: 'Core', purpose: 'Harder sets in every area, with sectional timing.' },
      { id: 'practice', name: 'Practice', purpose: 'No new topics. Sectional tests and learning to choose which questions to attempt.' },
      { id: 'revision', name: 'Revision', purpose: 'No new topics. Mostly full-length mocks and analysing them.' },
    ],
    subjects: [
      { id: 'qa', name: 'Quantitative Ability', topics: {
        foundation: ['Number System (Divisibility, Remainders, Factors, HCF and LCM)', 'Percentages', 'Profit and Loss', 'Ratio and Proportion', 'Averages', 'Time, Speed and Distance', 'Time and Work', 'Simple and Compound Interest', 'Mixtures and Alligations'],
        core: ['Linear and Quadratic Equations', 'Inequalities', 'Functions', 'Logarithms, Surds and Indices', 'Progressions', 'Geometry (Triangles, Circles, Polygons)', 'Coordinate Geometry and Basic Trigonometry', 'Mensuration', 'Permutation and Combination', 'Probability', 'Set Theory'],
      } },
      { id: 'varc', name: 'Verbal Ability and Reading Comprehension', topics: {
        foundation: ['Reading Comprehension', 'Para Jumbles (Sentence Ordering)'],
        core: ['Para Summary', 'Odd Sentence Out'],
      } },
      { id: 'dilr', name: 'Data Interpretation and Logical Reasoning', topics: {
        foundation: ['Data Interpretation (Tables, Bar and Line Graphs, Pie Charts, Caselets)', 'Arrangements (Linear and Circular)'],
        core: ['Selection and Grouping', 'Games and Tournaments', 'Networks and Routes', 'Scheduling', 'Binary Logic', 'Venn Diagrams and Sets'],
      } },
      PRACTICE_SUBJECT(
        ['Take timed sectional tests', 'Practise reading varied long-form text for Reading Comprehension', 'Practise picking which DILR sets to attempt and which to skip'],
        ['Take full-length mock tests in exam conditions', 'Spend as long analysing a mock as taking it', 'Revise formulas and shortcuts from your own notes', 'Go back to the areas where mocks keep costing you marks'],
      ),
    ],
  },

  // ────────────────────────────────────────────────────────────────── CUET UG
  cuet: {
    about: 'Language test(s), domain subjects chosen by you, and a General Test. Which sections you take depends on the courses and universities you apply to.',
    volatile: true,
    caveat: 'CUET changes between years, and the domain subjects you take depend on the courses you target. Domain subjects follow the Class 12 syllabus of each subject and are not listed here, so check the current NTA information bulletin for your subjects and for which sections are required.',
    stages: [
      { id: 'foundation', name: 'Foundation', purpose: 'Language and General Test basics, and a plan for your own domain subjects.' },
      { id: 'core', name: 'Core', purpose: 'The harder question types, plus your domain subjects.' },
      { id: 'practice', name: 'Practice', purpose: 'No new topics. Timed sets and previous papers.' },
      { id: 'revision', name: 'Revision', purpose: 'No new topics. Full-length tests and your own notes.' },
    ],
    subjects: [
      { id: 'language', name: 'English (Language)', topics: {
        foundation: ['Reading Comprehension (factual, literary, narrative passages)', 'Vocabulary (Synonyms, Antonyms)'],
        core: ['Verbal Ability (Rearranging Parts of a Sentence, Choosing the Correct Word)'],
      } },
      { id: 'general', name: 'General Test', topics: {
        foundation: ['General Knowledge', 'Current Affairs', 'Numerical Ability (Arithmetic, Basic Algebra, Mensuration)'],
        core: ['General Mental Ability', 'Quantitative Reasoning', 'Logical and Analytical Reasoning'],
      } },
      { id: 'domain', name: 'Your domain subjects', kind: 'tasks', topics: {
        foundation: ['Pick your domain subjects from the courses and universities you are targeting', 'Get the official syllabus for each of your chosen subjects'],
        core: ['Go through the Class 12 NCERT chapters of each chosen subject, one subject at a time'],
      } },
      PRACTICE_SUBJECT(
        ['Solve timed sets for each section you will take', 'Solve previous years’ CUET papers for your subjects'],
        ['Take full-length mock tests in exam conditions', 'Go through every wrong answer and write down why it went wrong', 'Revise your own notes for each domain subject'],
      ),
    ],
  },
};
