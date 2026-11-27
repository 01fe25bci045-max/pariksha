
const express = require("express");
const fs = require("fs");
const path = require("path");
const crypto = require("crypto");

const app = express();
const PORT = process.env.PORT || 3001;
const DATA_FILE = path.join(__dirname, "data.json");

app.use(express.json());
app.use(express.static(path.join(__dirname, "public")));

// Initial application data
function initialData() {
    return {
        users: [
            {
                id: "S001",
                name: "Aarav Student",
                email: "student@pariksha.com",
                password: "student123",
                role: "student"
            },
            {
                id: "F001",
                name: "Priya Faculty",
                email: "faculty@pariksha.com",
                password: "faculty123",
                role: "faculty"
            },
            {
                id: "A001",
                name: "System Admin",
                email: "admin@pariksha.com",
                password: "admin123",
                role: "admin"
            }
        ],

        exams: [
            {
                id: "EX101",
                title: "Introduction to Programming",
                subject: "Computer Science",
                date: new Date(Date.now() - 3600000).toISOString(),
                duration: 20,
                totalMarks: 10,
                status: "published",
                questions: [
                    {
                        id: "Q1",
                        text: "Which language is commonly used to write web page structure?",
                        options: ["HTML", "SQL", "C", "Python"],
                        answer: 0,
                        marks: 2
                    },
                    {
                        id: "Q2",
                        text: "Which keyword declares a constant in JavaScript?",
                        options: ["var", "let", "const", "static"],
                        answer: 2,
                        marks: 2
                    },
                    {
                        id: "Q3",
                        text: "What does CSS primarily control?",
                        options: ["Database", "Page styling", "Server hardware", "File storage"],
                        answer: 1,
                        marks: 2
                    },
                    {
                        id: "Q4",
                        text: "Which data structure follows FIFO?",
                        options: ["Stack", "Tree", "Queue", "Graph"],
                        answer: 2,
                        marks: 2
                    },
                    {
                        id: "Q5",
                        text: "Which protocol is used to transfer web pages?",
                        options: ["HTTP", "FTP only", "SMTP", "SSH"],
                        answer: 0,
                        marks: 2
                    }
                ]
            }
        ],

        attempts: [],
        logs: []
    };
}

// Load and save data
function loadData() {
    if (!fs.existsSync(DATA_FILE)) {
        fs.writeFileSync(
            DATA_FILE,
            JSON.stringify(initialData(), null, 2)
        );
    }

    return JSON.parse(fs.readFileSync(DATA_FILE, "utf8"));
}

let db = loadData();

function save() {
    fs.writeFileSync(DATA_FILE, JSON.stringify(db, null, 2));
}

// Authentication middleware
function auth(req, res, next) {
    const id = req.headers["x-user-id"];
    const user = db.users.find(u => u.id === id);

    if (!user) {
        return res.status(401).json({
            error: "Please log in again."
        });
    }

    req.user = user;
    next();
}

// Role checking middleware
function role(...roles) {
    return (req, res, next) => {
        if (!roles.includes(req.user.role)) {
            return res.status(403).json({
                error: "You do not have permission to perform this action."
            });
        }

        next();
    };
}

// Safe user details
function safeUser(u) {
    return {
        id: u.id,
        name: u.name,
        email: u.email,
        role: u.role
    };
}

// Login API
app.post("/api/login", (req, res) => {
    const { email, password, role: requestedRole } = req.body || {};

    const user = db.users.find(u =>
        u.email.toLowerCase() === String(email || "").toLowerCase() &&
        u.password === password &&
        u.role === requestedRole
    );

    if (!user) {
        return res.status(401).json({
            error: "Invalid email, password, or role."
        });
    }

    res.json({
        user: safeUser(user)
    });
});

// Current user API
app.get("/api/me", auth, (req, res) => {
    res.json({
        user: safeUser(req.user)
    });
});

// Dashboard API
app.get("/api/dashboard", auth, (req, res) => {
    const exams = db.exams.map(e => ({
        ...e,
        questions: e.questions.map(({ answer, ...q }) => q)
    }));

    const attempts = db.attempts;

    res.json({
        exams,
        users: req.user.role === "admin"
            ? db.users.map(safeUser)
            : [],

        attempts: req.user.role === "student"
            ? attempts.filter(a => a.studentId === req.user.id)
            : attempts,

        logs: req.user.role === "student"
            ? db.logs.filter(l => l.studentId === req.user.id)
            : db.logs
    });
});

// Create examination API
app.post("/api/exams", auth, role("faculty", "admin"), (req, res) => {
    const {
        title,
        subject,
        date,
        duration,
        totalMarks,
        questions
    } = req.body || {};

    if (!title || !subject || !date ||
        !Array.isArray(questions) || !questions.length) {
        return res.status(400).json({
            error: "Enter exam details and at least one question."
        });
    }

    const exam = {
        id: "EX" + Date.now(),
        title,
        subject,
        date,
        duration: Number(duration) || 30,
        totalMarks: Number(totalMarks) ||
            questions.reduce((s, q) => s + Number(q.marks || 1), 0),

        status: "published",

        questions: questions.map((q, i) => ({
            id: "Q" + (i + 1),
            text: q.text,
            options: q.options,
            answer: Number(q.answer),
            marks: Number(q.marks) || 1
        }))
    };

    db.exams.push(exam);
    save();

    res.json({ exam });
});

// Delete examination API
app.delete("/api/exams/:id", auth, role("faculty", "admin"), (req, res) => {
    db.exams = db.exams.filter(e => e.id !== req.params.id);

    save();

    res.json({ ok: true });
});

// Submit examination API
app.post("/api/attempts", auth, role("student"), (req, res) => {
    const { examId, answers } = req.body || {};

    const exam = db.exams.find(e => e.id === examId);

    if (!exam) {
        return res.status(404).json({
            error: "Examination not found."
        });
    }

    if (db.attempts.some(a =>
        a.examId === examId && a.studentId === req.user.id
    )) {
        return res.status(409).json({
            error: "You have already submitted this examination."
        });
    }

    let score = 0;

    exam.questions.forEach((q, i) => {
        if (Number(answers[i]) === q.answer) {
            score += q.marks;
        }
    });

    const attempt = {
        id: "AT" + Date.now(),
        examId,
        examTitle: exam.title,
        studentId: req.user.id,
        studentName: req.user.name,
        answers,
        score,
        totalMarks: exam.totalMarks,
        submittedAt: new Date().toISOString(),
        status: "Submitted"
    };

    db.attempts.push(attempt);
    save();

    res.json({ attempt });
});

// Student activity log API
app.post("/api/logs", auth, role("student"), (req, res) => {
    const log = {
        id: crypto.randomUUID(),
        studentId: req.user.id,
        studentName: req.user.name,
        examId: req.body.examId,
        event: String(req.body.event || "Activity recorded"),
        time: new Date().toISOString()
    };

    db.logs.push(log);
    save();

    res.json({ ok: true });
});

// Users API
app.get("/api/users", auth, role("admin"), (req, res) => {
    res.json({
        users: db.users.map(safeUser)
    });
});

// Server health API
app.get("/api/health", (req, res) => {
    res.json({
        status: "ok"
    });
});

// Unknown API routes
app.use("/api", (req, res) => {
    res.status(404).json({
        error: "API route not found."
    });
});

// Serve frontend
app.get("*", (req, res) => {
    res.sendFile(path.join(__dirname, "public", "index.html"));
});

// Error handling
app.use((err, req, res, next) => {
    console.error(err);

    if (res.headersSent) {
        return next(err);
    }

    res.status(err.status || 500).json({
        error: err.message || "Internal server error."
    });
});

// Start server
app.listen(PORT, () => {
    console.log(`Pariksha is running at http://localhost:${PORT}`);
});
