const bcrypt = require('bcryptjs');
const User = require('../models/User');

const createDefaultUsers = async () => {
  try {
    // Check if any admin user exists
    const adminCount = await User.count({ where: { role: 'admin' } });

    if (adminCount === 0) {
      // In production the first admin password MUST come from the environment.
      const initialPassword = process.env.INITIAL_ADMIN_PASSWORD
        || (process.env.NODE_ENV === 'production' ? null : 'admin123');
      if (!initialPassword) {
        console.warn('⚠️ No admin user exists. Set INITIAL_ADMIN_PASSWORD and restart to create one.');
        return;
      }
      console.log('🔄 No admin user found. Creating initial admin...');

      await User.create({
        username: 'admin',
        password: await bcrypt.hash(initialPassword, 10),
        role: 'admin',
        isActive: true
      });

      console.log('✅ Initial admin user created (username: admin). Change the password after first login!');
    } else {
      console.log('👥 Admin user already exists');
    }
  } catch (error) {
    console.error('❌ Error creating default users:', error.message);
  }
};

module.exports = createDefaultUsers;