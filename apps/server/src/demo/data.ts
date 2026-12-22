import type { ApplicationStatus, ResumeData, UserRole } from "@tpo/shared";
import { DEMO_EMAIL_DOMAIN, DEMO_LOGIN_EMAILS } from "../utils/demo.js";

/** Fictional content for the public demo. seed.ts turns it into documents. */

export const companies = [
  { key: "nimbus", name: "Nimbus Cloudworks", industry: "Cloud software", verified: true },
  { key: "finloom", name: "Finloom Payments", industry: "Fintech", verified: true },
  { key: "agrivue", name: "Agrivue Analytics", industry: "Agritech", verified: true },
  { key: "voltura", name: "Voltura Mobility", industry: "Electric vehicles", verified: false },
] as const;
type CompanyKey = (typeof companies)[number]["key"];

export const recruiters = [
  { key: "meera", name: "Meera Krishnan", email: DEMO_LOGIN_EMAILS.recruiter, company: "nimbus", designation: "Campus Hiring Lead" },
  { key: "daniel", name: "Daniel D'Souza", email: `daniel.dsouza@${DEMO_EMAIL_DOMAIN}`, company: "finloom", designation: "Talent Partner" },
] as const satisfies { key: string; name: string; email: string; company: CompanyKey; designation: string }[];
type RecruiterKey = (typeof recruiters)[number]["key"];

export const admin = { key: "admin", name: "Dr. Kavita Rao", email: DEMO_LOGIN_EMAILS.tpo_admin };

interface DemoStudent {
  key: string;
  name: string;
  email: string;
  department: string;
  cgpa: number;
  resume: ResumeData;
}

function student(
  key: string,
  name: string,
  department: string,
  cgpa: number,
  degree: string,
  skills: string[],
  experience: [company: string, role: string, months: number, summary: string][],
  email = `${name.toLowerCase().replace(/[^a-z]+/g, ".")}@${DEMO_EMAIL_DOMAIN}`,
): DemoStudent {
  return {
    key,
    name,
    email,
    department,
    cgpa,
    resume: {
      skills,
      education: [{ institution: "Riverside Institute of Technology", degree, year: 2027 }],
      experience: experience.map(([company, role, durationMonths, summary]) => ({ company, role, durationMonths, summary })),
      totalExperienceMonths: experience.reduce((sum, [, , months]) => sum + months, 0),
    },
  };
}

const CS = "CSE";
const IT = "IT";
const EC = "ECE";
const ME = "Mechanical";
const CS_DEGREE = "B.Tech Computer Science and Engineering";
const IT_DEGREE = "B.Tech Information Technology";
const EC_DEGREE = "B.Tech Electronics and Communication";
const ME_DEGREE = "B.Tech Mechanical Engineering";

export const students: DemoStudent[] = [
  student("aarav", "Aarav Sharma", CS, 8.7, CS_DEGREE,
    ["Node.js", "TypeScript", "Express", "MongoDB", "React", "Docker", "Redis"],
    [
      ["Brightpath Labs", "Backend Intern", 6, "Built order and inventory REST APIs in Node.js and TypeScript, and cut average response time from 420ms to 150ms with Redis caching."],
      ["Campus Dev Club", "Project Lead", 8, "Led four students building an event-registration app with React, Express and MongoDB, used by 1,200 students."],
    ], DEMO_LOGIN_EMAILS.student),
  student("diya", "Diya Patel", CS, 9.1, CS_DEGREE,
    ["Python", "PyTorch", "scikit-learn", "SQL", "Pandas", "FastAPI"],
    [["Medisight Research", "Machine Learning Intern", 6, "Trained image classifiers for X-ray triage in PyTorch and served them behind a FastAPI endpoint."]]),
  student("rohan", "Rohan Gupta", CS, 7.9, CS_DEGREE,
    ["Java", "Spring Boot", "PostgreSQL", "Docker", "Kafka"],
    [["Ledgerline Systems", "Software Engineering Intern", 5, "Added idempotent payment retries to a Spring Boot service and moved nightly batch jobs to Kafka consumers."]]),
  student("ananya", "Ananya Iyer", IT, 8.4, IT_DEGREE,
    ["React", "TypeScript", "Tailwind CSS", "Figma", "Jest", "Accessibility"],
    [["Studio Kolam", "Frontend Intern", 6, "Rebuilt a booking flow in React and TypeScript, raising the Lighthouse accessibility score from 71 to 98."]]),
  student("kabir", "Kabir Singh", IT, 7.2, IT_DEGREE,
    ["AWS", "Linux", "Docker", "Terraform", "GitHub Actions", "Python"],
    [["Stackmoor Hosting", "DevOps Intern", 4, "Wrote Terraform modules for staging environments and cut deployment time from 25 to 8 minutes."]]),
  student("sneha", "Sneha Reddy", IT, 8.9, IT_DEGREE,
    ["SQL", "Python", "Power BI", "Excel", "Statistics", "Pandas"],
    [["Harvest Retail", "Data Analyst Intern", 6, "Built Power BI dashboards on weekly sales for 40 stores and automated the monthly reporting pipeline in Python."]]),
  student("vikram", "Vikram Nair", EC, 8.0, EC_DEGREE,
    ["C", "Embedded C", "STM32", "RTOS", "CAN bus", "Python"],
    [["Torqline Electronics", "Embedded Systems Intern", 6, "Wrote STM32 firmware for a battery monitoring board and debugged CAN bus timing faults."]]),
  student("ishita", "Ishita Banerjee", EC, 7.6, EC_DEGREE,
    ["Selenium", "Java", "Postman", "SQL", "Python", "JIRA"],
    [["Quillstack Software", "QA Intern", 5, "Automated 120 regression tests in Selenium and set up API contract checks in Postman."]]),
  student("arjun", "Arjun Mehta", ME, 7.4, ME_DEGREE,
    ["SolidWorks", "AutoCAD", "ANSYS", "MATLAB", "GD&T"],
    [["Presswell Components", "Design Intern", 4, "Redesigned a motor bracket in SolidWorks, saving 18% weight while passing ANSYS fatigue checks."]]),
  student("fatima", "Fatima Khan", ME, 8.6, ME_DEGREE,
    ["Python", "SQL", "MATLAB", "Tableau", "Statistics", "SolidWorks"],
    [["Gridwise Energy", "Data Science Intern", 5, "Forecast hourly plant load in Python and presented findings to operations in Tableau."]]),
];

interface DemoJob {
  key: string;
  company: CompanyKey;
  recruiter: RecruiterKey;
  title: string;
  description: string;
  requirements: string;
  requiredSkills: string[];
  eligibleDepartments: string[];
  minCgpa?: number;
  location: string;
  employmentType: "full_time" | "internship";
  status: "draft" | "open" | "closed";
  postedDaysAgo: number;
}

export const jobs: DemoJob[] = [
  {
    key: "backend", company: "nimbus", recruiter: "meera", status: "open", postedDaysAgo: 18,
    title: "Backend Engineer", location: "Bengaluru", employmentType: "full_time", minCgpa: 7,
    description: "Build the APIs behind our storage dashboard, used by 3,000 engineering teams.",
    requirements: "You will design and run Node.js services in TypeScript, model data in MongoDB, and own them in production. Experience with caching and containers is a plus.",
    requiredSkills: ["Node.js", "TypeScript", "MongoDB", "Docker"], eligibleDepartments: [CS, IT],
  },
  {
    key: "frontend", company: "nimbus", recruiter: "meera", status: "open", postedDaysAgo: 12,
    title: "Frontend Engineer", location: "Remote (India)", employmentType: "full_time",
    description: "Own the customer dashboard, from design review to release.",
    requirements: "You will build accessible React interfaces in TypeScript, work closely with design, and write tests for what you ship.",
    requiredSkills: ["React", "TypeScript", "Accessibility", "Jest"], eligibleDepartments: [CS, IT],
  },
  {
    key: "data-intern", company: "nimbus", recruiter: "meera", status: "closed", postedDaysAgo: 55,
    title: "Data Analyst Intern", location: "Hyderabad", employmentType: "internship",
    description: "A six-month internship turning product usage data into decisions.",
    requirements: "You will write SQL, build dashboards in Power BI, and explain what the numbers mean to product teams.",
    requiredSkills: ["SQL", "Python", "Power BI", "Statistics"], eligibleDepartments: [],
  },
  {
    key: "devops", company: "nimbus", recruiter: "meera", status: "draft", postedDaysAgo: 1,
    title: "Site Reliability Engineer", location: "Bengaluru", employmentType: "full_time",
    description: "Keep the platform fast and boring to operate.",
    requirements: "You will manage AWS infrastructure with Terraform, improve our CI pipelines, and share an on-call rotation.",
    requiredSkills: ["AWS", "Terraform", "Linux", "Docker"], eligibleDepartments: [CS, IT],
  },
  {
    key: "ml", company: "finloom", recruiter: "daniel", status: "open", postedDaysAgo: 9,
    title: "Machine Learning Engineer", location: "Mumbai", employmentType: "full_time", minCgpa: 8,
    description: "Detect payment fraud in under 100 milliseconds.",
    requirements: "You will train and serve models in Python, work with large SQL datasets, and monitor model quality in production.",
    requiredSkills: ["Python", "PyTorch", "SQL", "FastAPI"], eligibleDepartments: [],
  },
  {
    key: "qa", company: "finloom", recruiter: "daniel", status: "closed", postedDaysAgo: 48,
    title: "QA Automation Engineer", location: "Pune", employmentType: "full_time",
    description: "Make every payments release uneventful.",
    requirements: "You will automate UI and API tests, and work with developers to catch regressions before release.",
    requiredSkills: ["Selenium", "Java", "SQL", "Postman"], eligibleDepartments: [CS, IT, EC],
  },
];

interface DemoApplication {
  student: string;
  job: string;
  status: ApplicationStatus;
  daysAgo: number;
  /** Omitted for applicants left unscreened, so a visitor can run the real AI screening. */
  screening?: { score: number; reasoning: string };
}

export const applications: DemoApplication[] = [
  { student: "aarav", job: "backend", status: "interview", daysAgo: 16, screening: { score: 92, reasoning: "Six months building Node.js and TypeScript REST APIs with MongoDB, plus Redis caching that cut response time by more than half. Docker is listed. Meets every required skill." } },
  { student: "rohan", job: "backend", status: "shortlisted", daysAgo: 15, screening: { score: 58, reasoning: "Solid backend experience with payment services and Docker, but in Java and Spring Boot. No Node.js, TypeScript or MongoDB in the resume." } },
  { student: "kabir", job: "backend", status: "applied", daysAgo: 3 },
  { student: "diya", job: "backend", status: "applied", daysAgo: 2 },
  { student: "ananya", job: "frontend", status: "shortlisted", daysAgo: 11, screening: { score: 95, reasoning: "Rebuilt a booking flow in React and TypeScript and raised its accessibility score from 71 to 98. Jest is listed. Direct match for the role." } },
  { student: "kabir", job: "frontend", status: "rejected", daysAgo: 10, screening: { score: 12, reasoning: "Experience is in infrastructure and deployment automation. None of the required frontend skills appear in the resume." } },
  { student: "sneha", job: "data-intern", status: "offered", daysAgo: 50, screening: { score: 94, reasoning: "Built Power BI dashboards for 40 stores and automated reporting in Python. SQL and statistics are both listed. Meets every requirement." } },
  { student: "fatima", job: "data-intern", status: "rejected", daysAgo: 49, screening: { score: 72, reasoning: "Good Python forecasting work with SQL and statistics. Uses Tableau rather than Power BI, which the role asks for." } },
  { student: "aarav", job: "data-intern", status: "rejected", daysAgo: 47, screening: { score: 18, reasoning: "Strong software engineering background, but no SQL, Python, Power BI or statistics in the resume." } },
  { student: "diya", job: "ml", status: "interview", daysAgo: 8, screening: { score: 96, reasoning: "Trained PyTorch image classifiers and served them with FastAPI, which closely matches the role. Python and SQL are both listed." } },
  { student: "fatima", job: "ml", status: "screening", daysAgo: 6, screening: { score: 49, reasoning: "Good Python and SQL with real forecasting experience, but no PyTorch or FastAPI and no evidence of serving models in production." } },
  { student: "ishita", job: "qa", status: "offered", daysAgo: 44, screening: { score: 93, reasoning: "Automated 120 Selenium regression tests and set up Postman contract checks. Java and SQL are listed. Meets every requirement." } },
  { student: "rohan", job: "qa", status: "withdrawn", daysAgo: 43, screening: { score: 41, reasoning: "Java experience is relevant, but the resume shows no test automation, Selenium or Postman work." } },
];

interface DemoNotification {
  user: { role: UserRole; key: string };
  type: string;
  title: string;
  body: string;
  daysAgo: number;
  isRead?: boolean;
}

export const notifications: DemoNotification[] = [
  { user: { role: "student", key: "aarav" }, type: "status_change", title: "Your application status changed", body: 'Your application to "Backend Engineer" is now "interview".', daysAgo: 4 },
  { user: { role: "student", key: "aarav" }, type: "status_change", title: "Your application status changed", body: 'Your application to "Data Analyst Intern" is now "rejected".', daysAgo: 40, isRead: true },
  { user: { role: "recruiter", key: "meera" }, type: "new_application", title: "New application received", body: 'Diya Patel applied to "Backend Engineer".', daysAgo: 2 },
  { user: { role: "recruiter", key: "meera" }, type: "new_application", title: "New application received", body: 'Kabir Singh applied to "Backend Engineer".', daysAgo: 3 },
  { user: { role: "tpo_admin", key: "admin" }, type: "company_pending", title: "Company awaiting verification", body: "Voltura Mobility has been added and needs to be verified.", daysAgo: 1 },
];
