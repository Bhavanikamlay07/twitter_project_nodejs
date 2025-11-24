const express = require('express')
const {open} = require('sqlite')
const sqlite3 = require('sqlite3')
const path = require('path')
const bcrypt = require('bcrypt')
const jwt = require('jsonwebtoken')
const app = express()
app.use(express.json())

const dbPath = path.join(__dirname, 'twitterClone.db')
const initializeDBAndServer = async () => {
  try {
    db = await open({
      filename: dbPath,
      driver: sqlite3.Database,
    })
    app.listen(3000, () => {
      console.log('Server is running at http://localhost:3000')
    })
  } catch (e) {
    console.log(`DB Error: ${e.message}`)
    process.exit(1)
  }
}

initializeDBAndServer()

//API-1: Register User
app.post('/register/', async (request, response) => {
  const {username, password, name, gender} = request.body

  //Check if the user already exists
  const checkUserQuery = `SELECT * FROM user WHERE username = '${username}';`
  const dbUser = await db.get(checkUserQuery)

  if (dbUser) {
    response.status(400)
    response.send('User already exists')
  } else if (password.length < 6) {
    response.status(400)
    response.send('Password is too short')
  } else {
    // Hash the password
    const hashedPassword = await bcrypt.hash(password, 10)

    //Insert new user
    const createUserQuery = `
      INSERT INTO
        user (username, password, name, gender)
      VALUES
        (
          '${username}',
          '${hashedPassword}',
          '${name}',
          '${gender}'
        )`
    const dbResponse = await db.run(createUserQuery)
    response.status(200)
    response.send('User created successfully')
  }
})

//API-2: Login
app.post('/login/', async (request, response) => {
  const {username, password} = request.body

  const checkUserQuery = `SELECT * FROM user WHERE username = '${username}';`
  const existingUser = await db.get(checkUserQuery)

  if (existingUser === undefined) {
    response.status(400)
    response.send('Invalid user')
  } else {
    //compare passwords
    const isPasswordValid = await bcrypt.compare(
      password,
      existingUser.password,
    )
    if (isPasswordValid === false) {
      response.status(400)
      response.send('Invalid password')
    } else {
      const payload = {username: username, userId: existingUser.user_id}
      const jwtToken = jwt.sign(payload, 'MY_SECRET_TOKEN')
      response.send({jwtToken})
    }
  }
})

//Authenticate with JWT Token
const authenticateToken = (request, response, next) => {
  let jwtToken
  const authHeader = request.headers['authorization']
  if (authHeader !== undefined) {
    jwtToken = authHeader.split(' ')[1]
  }
  if (jwtToken === undefined) {
    response.status(401)
    response.send('Invalid JWT Token')
  } else {
    jwt.verify(jwtToken, 'MY_SECRET_TOKEN', (error, payload) => {
      if (error) {
        response.status(401)
        response.send('Invalid JWT Token')
      } else {
        request.userId = payload.userId
        next()
      }
    })
  }
}

//API-3: Returns the latest tweets of people whom the user follows. Return 4 tweets at a time
app.get('/user/tweets/feed/', authenticateToken, async (request, response) => {
  const {userId} = request
  const getTweetsQuery = `
    SELECT
      user.username,
      tweet.tweet,
      tweet.date_time AS dateTime
    FROM
      follower
      INNER JOIN tweet ON follower.following_user_id = tweet.user_id
      INNER JOIN user ON tweet.user_id = user.user_id
    WHERE
      follower.follower_user_id = ${userId}
    ORDER BY
      tweet.date_time DESC
    LIMIT 4;`
  const tweets = await db.all(getTweetsQuery)
  response.send(tweets)
})

//API-4: Returns the list of all names of people whom the user follows
app.get('/user/following/', authenticateToken, async (request, response) => {
  const userId = request.userId
  const getFollowingQuery = `
    SELECT
      user.name
    FROM 
      follower
      INNER JOIN user ON follower.following_user_id = user.user_id
    WHERE
      follower.follower_user_id = ${userId};`
  const followingList = await db.all(getFollowingQuery)
  response.send(followingList)
})

//API-5: Returns the list of all names of people who follows the user
app.get('/user/followers/', authenticateToken, async (request, response) => {
  const userId = request.userId
  const getFollowersQuery = `
    SELECT
      user.name
    FROM
      follower
      INNER JOIN user ON follower.follower_user_id = user.user_id
    WHERE
      follower.following_user_id = ${userId};`
  const followersList = await db.all(getFollowersQuery)
  response.send(followersList)
})

//API-6
app.get('/tweets/:tweetId/', authenticateToken, async (request, response) => {
  const {tweetId} = request.params
  const userId = request.userId
  // Step 1: Check if the tweet belongs to someone the user follows
  const checkTweetQuery = `
    SELECT
      tweet.user_id
    FROM
      tweet
      INNER JOIN follower ON tweet.user_id = follower.following_user_id
    WHERE
      tweet.tweet_id = ${tweetId} AND follower.follower_user_id = ${userId};`
  const tweetAuthor = await db.get(checkTweetQuery)

  if (!tweetAuthor) {
    response.status(401)
    response.send('Invalid Request')
  } else {
    // Step 2: Get tweet, likes count, replies count, and date-time
    const tweetDetailsQuery = `
      SELECT
        tweet.tweet,
        COUNT(DISTINCT like.like_id) AS likes,
        COUNT(DISTINCT reply.reply_id) AS replies,
        tweet.date_time AS dateTime
      FROM
        tweet
        LEFT JOIN like ON tweet.tweet_id = like.tweet_id
        LEFT JOIN reply ON tweet.tweet_id = reply.tweet_id
      WHERE
        tweet.tweet_id = ${tweetId};`
    const tweetDetails = await db.get(tweetDetailsQuery)
    response.send(tweetDetails)
  }
})

//API-7
app.get(
  '/tweets/:tweetId/likes/',
  authenticateToken,
  async (request, response) => {
    const {tweetId} = request.params
    const userId = request.userId
    // Check if the tweet belongs to someone the user follows
    const checkTweetQuery = `
      SELECT tweet.user_id
      FROM tweet
      INNER JOIN follower ON tweet.user_id = follower.following_user_id
      WHERE tweet.tweet_id = ${tweetId} AND follower.follower_user_id = ${userId};
  `
    const tweetOwner = await db.get(checkTweetQuery)
    if (!tweetOwner) {
      response.status(401)
      response.send('Invalid Request')
    } else {
      const getLikesQuery = `
      SELECT user.username
      FROM like
      INNER JOIN user ON like.user_id = user.user_id
      WHERE like.tweet_id = ${tweetId};
    `
      const likedUsers = await db.all(getLikesQuery)
      const likesArray = likedUsers.map(user => user.username)
      response.send({likes: likesArray})
    }
  },
)

// API-8: Get replies to a tweet (only if user follows the tweet's author)
app.get(
  '/tweets/:tweetId/replies/',
  authenticateToken,
  async (request, response) => {
    const {tweetId} = request.params
    const userId = request.userId

    // Check if the tweet belongs to someone the user follows
    const checkTweetQuery = `
    SELECT tweet.user_id
    FROM tweet
    INNER JOIN follower ON tweet.user_id = follower.following_user_id
    WHERE tweet.tweet_id = ${tweetId} AND follower.follower_user_id = ${userId};
  `
    const tweetOwner = await db.get(checkTweetQuery)

    if (!tweetOwner) {
      response.status(401)
      response.send('Invalid Request')
    } else {
      const getRepliesQuery = `
      SELECT user.name, reply.reply
      FROM reply
      INNER JOIN user ON reply.user_id = user.user_id
      WHERE reply.tweet_id = ${tweetId};
    `
      const repliesArray = await db.all(getRepliesQuery)
      response.send({replies: repliesArray})
    }
  },
)

//API-9: Returns a list of all tweets of the user
app.get('/user/tweets/', authenticateToken, async (request, response) => {
  const userId = request.userId
  const getUserTweetsQuery = `
    SELECT 
      tweet.tweet,
      COUNT(DISTINCT like.like_id) AS likes,
      COUNT(DISTINCT reply.reply_id) AS replies,
      tweet.date_time AS dateTime
    FROM 
      tweet
      LEFT JOIN like ON tweet.tweet_id = like.tweet_id
      LEFT JOIN reply ON tweet.tweet_id = reply.tweet_id
    WHERE 
      tweet.user_id = ${userId}
    GROUP BY 
      tweet.tweet_id
    ORDER BY 
      tweet.date_time DESC;
  `
  const tweets = await db.all(getUserTweetsQuery)
  response.send(tweets)
})

//API-10: Create a tweet in the tweet table
app.post('/user/tweets/', authenticateToken, async (request, response) => {
  const userId = request.userId
  const {tweet} = request.body
  const currentDateTime = new Date()
    .toISOString()
    .replace('T', ' ')
    .slice(0, 19)

  const createTweetQuery = `
    INSERT INTO tweet (tweet, user_id, date_time)
    VALUES ('${tweet}', ${userId}, '${currentDateTime}');`
  await db.run(createTweetQuery)
  response.send('Created a Tweet')
})

//API-11
app.delete(
  '/tweets/:tweetId/',
  authenticateToken,
  async (request, response) => {
    const {tweetId} = request.params
    const userId = request.userId
    // Check if the tweet belongs to the user
    const checkTweetOwnerQuery = `
    SELECT * FROM tweet WHERE tweet_id = ${tweetId} AND user_id = ${userId};
  `
    const tweet = await db.get(checkTweetOwnerQuery)

    if (!tweet) {
      response.status(401)
      response.send('Invalid Request')
    } else {
      const deleteTweetQuery = `
      DELETE FROM tweet WHERE tweet_id = ${tweetId};
    `
      await db.run(deleteTweetQuery)
      response.send('Tweet Removed')
    }
  },
)

module.exports = app