const express = require('express');
const bcrypt = require('bcryptjs');
const otpGenerator = require('otp-generator');
const nodemailer = require('nodemailer'); // Import nodemailer
const router = express.Router();

const User = require('../model/User');

// In-memory store for captchas (for demonstration purposes)
const captchas = {};

// Function to generate a simple alphanumeric captcha
const generateCaptcha = () => {
  const characters = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789';
  let captcha = '';
  for (let i = 0; i < 6; i++) {
    captcha += characters.charAt(Math.floor(Math.random() * characters.length));
  }
  const captchaId = Date.now().toString(); // Simple unique ID
  captchas[captchaId] = captcha;
  // Set a timeout to clear the captcha after some time (e.g., 5 minutes)
  setTimeout(() => {
    delete captchas[captchaId];
  }, 5 * 60 * 1000); // 5 minutes
  return { captchaId, captcha };
};

// Nodemailer transporter setup
// const transporter = nodemailer.createTransport({
//   service: 'gmail', // You can use other services like 'outlook', 'yahoo', etc.
//   auth: {
//     user: process.env.EMAIL_USER,
//     pass: process.env.EMAIL_PASS,
//   },
// });
//pre struvture for more detailed SMTP configuration
const transporter = nodemailer.createTransport({
            host: "smtp.gmail.com",
            port: 587,
            secure: false, // true for port 465, false for other ports
            auth: {
              user: process.env.EMAIL_USER,
              pass: process.env.EMAIL_PASS,
            },
        });

//End

// Function to send OTP email
const sendOtpEmail = async (email, otp, type) => {
  let subject = 'Your One-Time Password (OTP) for MERN Application';
  let body = `<p>Your One-Time Password (OTP) is: <strong>${otp}</strong></p><p>This OTP is valid for 5 minutes.</p>`;

  if (type === 'registration') {
    subject = 'Your One-Time Password (OTP) for Registration';
    body = `<p>Your One-Time Password (OTP) for Registration is: <strong>${otp}</strong></p><p>This OTP is valid for 5 minutes.</p>`;
  } else if (type === 'login') {
    subject = 'Your One-Time Password (OTP) for Login';
    body = `<p>Your One-Time Password (OTP) for Login is: <strong>${otp}</strong></p><p>This OTP is valid for 5 minutes.</p>`;
  }

  const mailOptions = {
    from: process.env.EMAIL_USER,
    to: email,
    subject: subject,
    html: body,
  };

  try {
    await transporter.sendMail(mailOptions);
    console.log(`OTP sent to ${email}`);
  } catch (error) {
    console.error(`Error sending OTP to ${email}:`, error);
    // Log the full error object for more detailed debugging
    console.error("Nodemailer error details:", error);
    throw new Error('Failed to send OTP email.');
  }
};

router.get('/', function (req, res) {
    res.send("This is User Home Page....!!!")
});

// Captcha generation route
router.get('/generate-captcha', (req, res) => {
  const { captchaId, captcha } = generateCaptcha();
  res.status(200).json({ captchaId, captcha });
});

//Post Method
router.post('/register', async (req, res) => {
  try {
    const { userid, name, email, password, contact, captchaInput, captchaId } = req.body;

    // Verify captcha
    console.log("Register Captcha Verification:");
    console.log("captchaId:", captchaId);
    console.log("captchaInput:", captchaInput);
    console.log("Stored Captcha:", captchas[captchaId]);
    if (!captchaInput || !captchaId || captchas[captchaId] !== captchaInput) {
      delete captchas[captchaId]; // Invalidate used or incorrect captcha
      return res.status(400).json({ message: "Invalid captcha. Please try again." });
    }
    delete captchas[captchaId]; // Captcha verified, remove it

    // Check if user already exists
    const existingUser = await User.findOne({ userid });
    if (existingUser) {
      return res.status(409).json({ message: "User ID already exists." });
    }

    const salt = await bcrypt.genSalt(10);
    const hashedPassword = await bcrypt.hash(password, salt);

    // Generate OTP
    const otp = otpGenerator.generate(6, { upperCaseAlphabets: false, specialChars: false, lowerCaseAlphabets: false });

    // Return user data and OTP for temporary storage on frontend
    // User will be saved to DB only after OTP verification
    // Send OTP via email
    await sendOtpEmail(email, otp, 'registration');

    res.status(200).json({
      message: "OTP sent for verification. Please verify to complete registration.",
      tempUser: {
        userid,
        name,
        email,
        password: hashedPassword, // Store hashed password temporarily
        contact,
        otp,
        otpExpiresAt: new Date(Date.now() + 5 * 60 * 1000) // 5 minutes validity
      }
    });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: err.message });
  }
});

// Login with OTP generation
router.post('/login-otp', async (req, res) => {
  try {
    const { userid, password, captchaInput, captchaId } = req.body;

    // Verify captcha
    console.log("Login Captcha Verification:");
    console.log("captchaId:", captchaId);
    console.log("captchaInput:", captchaInput);
    console.log("Stored Captcha:", captchas[captchaId]);
    if (!captchaInput || !captchaId || captchas[captchaId] !== captchaInput) {
      delete captchas[captchaId]; // Invalidate used or incorrect captcha
      return res.status(400).json({ message: "Invalid captcha. Please try again." });
    }
    delete captchas[captchaId]; // Captcha verified, remove it
    const user = await User.findOne({ userid });

    if (!user) {
      return res.status(400).json({ message: "Invalid credentials" });
    }

    const isMatch = await bcrypt.compare(password, user.password);
    if (!isMatch) {
      return res.status(400).json({ message: "Invalid credentials" });
    }

    // Generate OTP
    const otp = otpGenerator.generate(6, { upperCaseAlphabets: false, specialChars: false, lowerCaseAlphabets: false });
    user.otp = otp;
    user.otpExpiresAt = new Date(Date.now() + 5 * 60 * 1000); // OTP valid for 5 minutes
    await user.save();

    // Send OTP via email
    await sendOtpEmail(user.email, otp, 'login');

    res.status(200).json({ message: "OTP sent for verification" });
    
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: err.message });
  }
});

// Resend OTP
router.post('/resend-otp', async (req, res) => {
  try {
    const { userid } = req.body;
    const user = await User.findOne({ userid });

    if (!user) {
      return res.status(404).json({ message: "User not found." });
    }

    // Generate new OTP
    const otp = otpGenerator.generate(6, { upperCaseAlphabets: false, specialChars: false, lowerCaseAlphabets: false });
    user.otp = otp;
    user.otpExpiresAt = new Date(Date.now() + 5 * 60 * 1000); // OTP valid for 5 minutes
    await user.save();

    // Send new OTP via email
    // For resend, we can assume it's for login if the user already exists in DB
    // Or we could pass a type from the frontend if we want to distinguish
    await sendOtpEmail(user.email, otp, 'login');

    res.status(200).json({ message: "New OTP sent for verification." });
 
   } catch (err) {
     console.error(err);
     res.status(500).json({ error: err.message });
   }
 });

// Verify OTP
router.post('/verify-otp', async (req, res) => {
  try {
    const { userid, otp, tempUser } = req.body;

    let user;
    if (tempUser) {
      // This is a registration OTP verification
      user = new User({
        userid: tempUser.userid,
        name: tempUser.name,
        email: tempUser.email,
        password: tempUser.password, // Already hashed
        contact: tempUser.contact,
        otp: tempUser.otp,
        otpExpiresAt: tempUser.otpExpiresAt,
      });
    } else {
      // This is a login OTP verification
      user = await User.findOne({ userid });
    }

    if (!user || user.otp !== otp || user.otpExpiresAt < new Date()) {
      return res.status(400).json({ message: "Invalid or expired OTP" });
    }

    // OTP is valid, clear it and save/update user
    user.otp = undefined;
    user.otpExpiresAt = undefined;
    // You might want to add a field like `isVerified: true` to the User model
    const savedUser = await user.save();

    res.status(200).json({ message: "OTP verified successfully", user: savedUser });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: err.message });
  }
});


//Get all Method
router.get('/getAll', (req, res) => {
    res.send('Get All API')
})

//Get by ID Method
router.get('/getOne/:id', (req, res) => {
    res.send('Get by ID API')
})

//Update by ID Method
router.patch('/update/:id', (req, res) => {
    res.send('Update by ID API')
})

//Delete by ID Method
router.delete('/delete/:id', (req, res) => {
    res.send('Delete by ID API')
})

module.exports = router