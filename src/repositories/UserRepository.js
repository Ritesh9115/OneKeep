// =========================================================================
// ONE KEEP — User & Authentication Repository
// Secure OTP challenge generation, hash comparison, and session management
// =========================================================================

const crypto = require('crypto');

class UserRepository {
  /**
   * @param {import('@prisma/client').PrismaClient} prisma
   */
  constructor(prisma) {
    this.prisma = prisma;
  }

  /**
   * Hash a plaintext OTP using HMAC-SHA256 with server-side pepper.
   * Plaintext OTPs are NEVER stored in the database.
   * 
   * @param {string} plaintextOtp
   * @returns {string}
   */
  hashOtp(plaintextOtp) {
    const pepper = process.env.OTP_SECRET_PEPPER || 'onekeep_secure_pepper_default';
    return crypto.createHmac('sha256', pepper).update(plaintextOtp).digest('hex');
  }

  /**
   * Issue a new OTP challenge with attempt limits and expiration timestamp.
   * 
   * @param {Object} params
   * @param {string} params.phoneNumber
   * @param {string} params.plaintextOtp
   * @param {string} [params.purpose='LOGIN']
   * @param {number} [params.ttlMinutes=5]
   * @param {string} [params.ipAddress]
   * @param {string} [params.userAgent]
   */
  async createOtpChallenge({
    phoneNumber,
    plaintextOtp,
    purpose = 'LOGIN',
    ttlMinutes = 5,
    ipAddress = null,
    userAgent = null,
  }) {
    const otpCodeHash = this.hashOtp(plaintextOtp);
    const expiresAt = new Date(Date.now() + ttlMinutes * 60 * 1000);

    return this.prisma.otpChallenge.create({
      data: {
        phoneNumber,
        otpCodeHash,
        purpose,
        attemptCount: 0,
        maxAttempts: 5,
        expiresAt,
        ipAddress,
        userAgent,
      },
    });
  }

  /**
   * Verify an entered OTP against active unexpired challenges.
   * Increments attempt_count; marks consumed upon match.
   * 
   * @param {Object} params
   * @param {string} params.phoneNumber
   * @param {string} params.plaintextOtp
   * @param {string} [params.purpose='LOGIN']
   * @returns {Promise<{verified: boolean, error?: string}>}
   */
  async verifyOtp({ phoneNumber, plaintextOtp, purpose = 'LOGIN' }) {
    const challenge = await this.prisma.otpChallenge.findFirst({
      where: {
        phoneNumber,
        purpose,
        consumedAt: null,
        expiresAt: { gt: new Date() },
      },
      orderBy: { createdAt: 'desc' },
    });

    if (!challenge) {
      return { verified: false, error: 'CHALLENGE_EXPIRED_OR_NOT_FOUND' };
    }

    if (challenge.attemptCount >= challenge.maxAttempts) {
      return { verified: false, error: 'MAX_ATTEMPTS_EXCEEDED' };
    }

    const calculatedHash = this.hashOtp(plaintextOtp);
    const isMatch = crypto.timingSafeEqual(
      Buffer.from(calculatedHash, 'hex'),
      Buffer.from(challenge.otpCodeHash, 'hex')
    );

    if (!isMatch) {
      await this.prisma.otpChallenge.update({
        where: { id: challenge.id },
        data: { attemptCount: challenge.attemptCount + 1 },
      });
      return { verified: false, error: 'INVALID_OTP' };
    }

    // Mark successfully consumed
    await this.prisma.otpChallenge.update({
      where: { id: challenge.id },
      data: { consumedAt: new Date() },
    });

    return { verified: true };
  }
}

module.exports = UserRepository;
