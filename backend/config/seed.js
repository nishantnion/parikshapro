const bcrypt = require('bcryptjs');
require('dotenv').config();
const { EXAMS, categoryRow } = require('./examCatalogue');

const seed = async () => {
  const { sequelize, User, ExamCategory, Contest } = require('../models');

  try {
    await sequelize.authenticate();
    console.log('✅ DB connected');
    await sequelize.sync({ alter: true });
    console.log('✅ Tables synced');

    // Seed exam categories: one row per catalogue exam, generated from config/examCatalogue.js (the same list
    // routes/exams.js serves and docs/migrations/2026-10-exam-catalogue.sql inserts), so they cannot drift.
    const categories = Object.keys(EXAMS).map(categoryRow);

    // Same rule as the migration SQL: a new row gets everything, an existing one only has its PATTERN refreshed - name_hi, icon,
    // color, subject and is_active (the kill switch) are never reset by a re-seed.
    const PATTERN = ['name', 'sections_config', 'total_questions', 'duration_minutes', 'marking_scheme'];
    for (const cat of categories) {
      const [row, created] = await ExamCategory.findOrCreate({ where: { id: cat.id }, defaults: cat });
      if (!created) await row.update(Object.fromEntries(PATTERN.map(k => [k, cat[k]])));
    }
    console.log('✅ Exam categories seeded');

    // Seed admin user
    const adminExists = await User.findOne({ where: { email: 'admin@parikshapro.in' } });
    if (!adminExists) {
      // A fixed, published password for a superadmin is how a database ends up
      // owned by whoever reads the README. Production must name its own; the
      // well-known default exists only so local and QA seeds keep working.
      const isProd = process.env.NODE_ENV === 'production';
      const fromEnv = process.env.ADMIN_PASSWORD;
      const adminPassword = fromEnv || (isProd ? null : 'Admin@123');
      if (!adminPassword) {
        throw new Error('ADMIN_PASSWORD (12+ characters) must be set to seed the admin user in production.');
      }
      // The length rule is for a password a person chose. The built-in local default
      // is deliberately short and well known, and checking it too made every local
      // and QA seed fail — it is only ever used outside production.
      if (fromEnv && fromEnv.length < 12) {
        throw new Error('ADMIN_PASSWORD must be at least 12 characters.');
      }
      const password_hash = await bcrypt.hash(adminPassword, 12);
      await User.create({
        name: 'Admin', email: 'admin@parikshapro.in', password_hash,
        role: 'superadmin', is_verified: true, plan_type: 'elite',
        tests_remaining: 9999, referral_code: 'PPADMIN',
      });
      console.log('✅ Admin user created: admin@parikshapro.in');
    }

    // Seed sample contests
    const contestCount = await Contest.count();
    if (contestCount === 0) {
      const sunday = new Date();
      sunday.setDate(sunday.getDate() + (7 - sunday.getDay()) % 7 || 7);
      sunday.setHours(10, 0, 0, 0);

      const contests = [
        { title: 'JEE Sunday Grand Contest', exam_category_id: 'jee', scheduled_at: sunday, enrollment_fee: 11, duration_minutes: 180, status: 'registration_open', prize_description: { top3: '1 Month Pro', top10: '5 Free Tests' } },
        { title: 'NEET Weekly Blast', exam_category_id: 'neet', scheduled_at: new Date(sunday.getTime() + 2 * 3600000), enrollment_fee: 11, duration_minutes: EXAMS.neet.duration, status: 'registration_open', prize_description: { top3: '1 Month Pro', top10: '5 Free Tests' } },
        { title: 'UPSC Aspirants Contest', exam_category_id: 'upsc', scheduled_at: new Date(sunday.getTime() + 4 * 3600000), enrollment_fee: 11, duration_minutes: 120, status: 'upcoming', prize_description: { top3: '1 Month Pro', top10: '5 Free Tests' } },
        { title: 'Banking Bonanza', exam_category_id: 'ibps', scheduled_at: new Date(sunday.getTime() + 7 * 24 * 3600000), enrollment_fee: 11, duration_minutes: 60, status: 'upcoming', prize_description: { top3: '1 Month Pro', top10: '5 Free Tests' } },
        { title: 'SSC CGL Mega Test', exam_category_id: 'ssc', scheduled_at: new Date(sunday.getTime() + 7 * 24 * 3600000 + 2 * 3600000), enrollment_fee: 11, duration_minutes: 60, status: 'upcoming', prize_description: { top3: '1 Month Pro', top10: '5 Free Tests' } },
      ];

      for (const c of contests) await Contest.create(c);
      console.log('✅ Sample contests seeded');
    }

    console.log('\n🚀 Database seeded successfully!');
    console.log('📧 Admin login: admin@parikshapro.in (password: ADMIN_PASSWORD, or the local default outside production)');
    process.exit(0);
  } catch (err) {
    console.error('❌ Seed failed:', err.message);
    process.exit(1);
  }
};

seed();
