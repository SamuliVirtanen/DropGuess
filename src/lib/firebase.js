// Import the functions you need from the SDKs you need
import { initializeApp } from "firebase/app";
import { getAnalytics } from "firebase/analytics";
import { getDatabase } from 'firebase/database';
// TODO: Add SDKs for Firebase products that you want to use
// https://firebase.google.com/docs/web/setup#available-libraries

// Your web app's Firebase configuration
// For Firebase JS SDK v7.20.0 and later, measurementId is optional
const firebaseConfig = {
    apiKey: "AIzaSyCnj9FXvNMXr4SUkquf5AEw3Ex4CbyUYQc",
    authDomain: "dropguess-3a03e.firebaseapp.com",
    databaseURL: "https://dropguess-3a03e-default-rtdb.europe-west1.firebasedatabase.app",
    projectId: "dropguess-3a03e",
    storageBucket: "dropguess-3a03e.firebasestorage.app",
    messagingSenderId: "659687049055",
    appId: "1:659687049055:web:556a7663059bbb4a3798ea",
    measurementId: "G-3SYKHQBQMK"
};

// Initialize Firebase
const app = initializeApp(firebaseConfig);
const analytics = getAnalytics(app);
export const db = getDatabase(app); 