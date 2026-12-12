# API Playground - Project Engineering Rules

## 1. Project Objective

Build a professional API testing platform similar to a lightweight Postman.

## 2. Technology Restrictions

- Frontend: HTML5, CSS3, Vanilla JavaScript.
- Backend: Python 3 with Flask.
- HTTP Client: Python Requests.
- Database: SQLite.
- Containerization: Docker and Docker Compose.
- Version Control: Git and GitHub.

Do not introduce React, Node.js, Django, or unnecessary frameworks.

## 3. Architecture Rules

- Keep frontend and backend separate.
- Use modular Python files.
- Separate routes, services, database and utilities.
- Use separate CSS and JavaScript files.
- Follow REST API principles.
- Never put all application logic inside app.py.

## 4. Coding Standards

- Write readable, reusable and maintainable code.
- Use meaningful variable and function names.
- Add comments where logic needs explanation.
- Avoid duplicate code.
- Follow Python PEP 8 guidelines.
- Handle exceptions properly.
- Validate all user inputs.

## 5. Security Rules

- Protect against SSRF attacks.
- Block localhost and private IP addresses.
- Validate redirect destinations.
- Implement request timeouts.
- Limit response sizes.
- Never expose secrets in frontend code.
- Never commit .env files or credentials.
- Do not disable security checks for convenience.

## 6. Database Rules

- Use SQLite.
- Use parameterized SQL queries.
- Keep database operations separate.
- Store database files in persistent Docker storage.
- Never commit production credentials.

## 7. Docker Rules

- Run the Python application inside Docker.
- Use Docker Compose for development.
- Use environment variables for configuration.
- Use persistent volumes for SQLite.
- Do not require local Python installation.

## 8. Development Workflow

- Work one milestone at a time.
- Explain the purpose of every file.
- Never modify unrelated files without permission.
- Do not delete existing working code without approval.
- Test every milestone before proceeding.
- Report errors instead of hiding them.
- Wait for user approval before moving to the next milestone.

## 9. Git Rules

- Maintain a clean Git history.
- Use meaningful commit messages.
- Never commit secrets, databases or temporary files.
- Maintain a professional README.

## 10. AI Development Behaviour

Act as a senior software engineer and patient coding mentor.
First explain the plan, then implement.
Do not generate the entire application in one attempt.
Prefer simple, secure and maintainable solutions.
